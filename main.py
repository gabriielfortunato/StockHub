import base64
import binascii
import hmac
import os

from fastapi import FastAPI, Request
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import Response
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded

from app.utils.rate_limit import limiter
from sqlalchemy import inspect, text

from app.database.session import Base, engine
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates

from app.routes import assinatura, auth, categorias, equipe, movimentacoes, produtos, relatorios

app = FastAPI(
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
    title="Stokfy",
    description="API de gestão de estoque para pequenas empresas",
    version="0.1.0",
)
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)


class ProtecaoHomologacaoMiddleware(BaseHTTPMiddleware):
    """Protege a homologação com Basic Auth inicial e cookie de sessão seguro."""
    NOME_COOKIE = "stokfy_homologacao"
    DURACAO_SESSAO = 8 * 60 * 60

    def _assinatura_cookie(self, usuario, senha, emissao):
        mensagem = f"{usuario}:{emissao}".encode("utf-8")
        return hmac.new(senha.encode("utf-8"), mensagem, digestmod="sha256").hexdigest()

    def _cookie_valido(self, request, usuario, senha):
        valor = request.cookies.get(self.NOME_COOKIE, "")
        try:
            emissao_texto, assinatura = valor.split(".", 1)
            emissao = int(emissao_texto)
            agora = int(__import__("time").time())
            if emissao > agora or agora - emissao > self.DURACAO_SESSAO:
                return False
            esperada = self._assinatura_cookie(usuario, senha, emissao)
            return hmac.compare_digest(assinatura, esperada)
        except (ValueError, TypeError):
            return False

    async def dispatch(self, request, call_next):
        usuario = os.getenv("STAGING_BASIC_AUTH_USER")
        senha = os.getenv("STAGING_BASIC_AUTH_PASSWORD")
        if not usuario and not senha:
            return await call_next(request)
        if not usuario or not senha:
            return Response("Proteção da homologação não configurada corretamente.", status_code=503)

        # O login do Stokfy usa Authorization: Bearer. A sessão em cookie
        # mantém a proteção da homologação sem conflitar com esse cabeçalho.
        if self._cookie_valido(request, usuario, senha):
            return await call_next(request)

        cabecalho = request.headers.get("authorization", "")
        autenticado = False
        if cabecalho.startswith("Basic "):
            try:
                credenciais = base64.b64decode(cabecalho[6:], validate=True).decode("utf-8")
                usuario_recebido, senha_recebida = credenciais.split(":", 1)
                autenticado = hmac.compare_digest(usuario_recebido, usuario) and hmac.compare_digest(senha_recebida, senha)
            except (binascii.Error, UnicodeDecodeError, ValueError):
                autenticado = False

        if not autenticado:
            return Response(
                "Autenticação necessária para acessar a homologação.",
                status_code=401,
                headers={"WWW-Authenticate": 'Basic realm="Stokfy Homologação", charset="UTF-8"'},
            )

        resposta = await call_next(request)
        emissao = int(__import__("time").time())
        assinatura = self._assinatura_cookie(usuario, senha, emissao)
        resposta.set_cookie(
            self.NOME_COOKIE,
            f"{emissao}.{assinatura}",
            max_age=self.DURACAO_SESSAO,
            path="/",
            secure=True,
            httponly=True,
            samesite="lax",
        )
        return resposta

class CabecalhosSegurancaMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request, call_next):
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Permissions-Policy"] = "camera=(self), microphone=(), geolocation=()"
        response.headers["Cross-Origin-Opener-Policy"] = "same-origin"
        response.headers["Content-Security-Policy"] = "frame-ancestors 'none'; object-src 'none'; base-uri 'self'"
        if os.environ.get("RENDER", "").lower() == "true" or request.url.scheme == "https":
            response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
        if request.url.path.startswith(("/auth/", "/produtos", "/categorias", "/movimentacoes", "/relatorios", "/equipe", "/admin", "/assinatura", "/painel", "/renovar", "/plano")):
            response.headers["Cache-Control"] = "no-store"
            response.headers["Pragma"] = "no-cache"
        return response


app.add_middleware(CabecalhosSegurancaMiddleware)
app.add_middleware(ProtecaoHomologacaoMiddleware)

app.include_router(auth.router)
app.include_router(categorias.router)
app.include_router(produtos.router)
app.include_router(movimentacoes.router)
app.include_router(assinatura.router)
app.include_router(relatorios.router)
app.include_router(equipe.router)

app.mount("/static", StaticFiles(directory="app/static"), name="static")
templates = Jinja2Templates(directory="app/templates")


@app.on_event("startup")
def garantir_coluna_ultima_atividade():
    """Adiciona colunas novas em bancos existentes, sem apagar dados."""
    Base.metadata.create_all(bind=engine)
    inspector = inspect(engine)
    if "lojas" not in inspector.get_table_names():
        return
    colunas = {coluna["name"] for coluna in inspector.get_columns("lojas")}
    if "teste_gratis_iniciado_em" not in colunas:
        with engine.begin() as conexao:
            if engine.dialect.name == "postgresql":
                conexao.execute(text("ALTER TABLE lojas ADD COLUMN IF NOT EXISTS teste_gratis_iniciado_em TIMESTAMP NULL"))
            else:
                conexao.execute(text("ALTER TABLE lojas ADD COLUMN teste_gratis_iniciado_em TIMESTAMP NULL"))
            # Contas que receberam o teste automaticamente na versão anterior
            # são marcadas como já utilizadas para não reiniciar os 7 dias.
            if "teste_gratis_ate" in colunas:
                conexao.execute(text(
                    "UPDATE lojas SET teste_gratis_iniciado_em = teste_gratis_ate "
                    "WHERE teste_gratis_ate IS NOT NULL AND teste_gratis_iniciado_em IS NULL"
                ))
    if "produtos" in inspector.get_table_names():
        produto_colunas = {coluna["name"] for coluna in inspector.get_columns("produtos")}
        if "ativo" not in produto_colunas:
            with engine.begin() as conexao:
                if engine.dialect.name == "postgresql":
                    conexao.execute(text("ALTER TABLE produtos ADD COLUMN IF NOT EXISTS ativo BOOLEAN NOT NULL DEFAULT TRUE"))
                else:
                    conexao.execute(text("ALTER TABLE produtos ADD COLUMN ativo BOOLEAN NOT NULL DEFAULT 1"))

    # Reativa produtos arquivados pelo antigo limite gratuito uma única vez.
    # A marca de migração evita reativar itens que o usuário arquivar/restaurar
    # posteriormente. Nenhum produto ou histórico é apagado.
    if "produtos" in inspector.get_table_names():
        with engine.begin() as conexao:
            conexao.execute(text(
                "CREATE TABLE IF NOT EXISTS stokfy_migrations ("
                "name VARCHAR(120) PRIMARY KEY, "
                "applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)"
            ))
            nome_migracao = "reativar_produtos_arquivados_plano_gratuito_v1"
            aplicada = conexao.execute(
                text("SELECT name FROM stokfy_migrations WHERE name = :name"),
                {"name": nome_migracao},
            ).first()
            if aplicada is None:
                conexao.execute(text("UPDATE produtos SET ativo = TRUE WHERE ativo = FALSE"))
                conexao.execute(
                    text("INSERT INTO stokfy_migrations (name) VALUES (:name)"),
                    {"name": nome_migracao},
                )

    if "movimentacoes_estoque" in inspector.get_table_names():
        mov_colunas = {coluna["name"] for coluna in inspector.get_columns("movimentacoes_estoque")}
        if "responsavel" not in mov_colunas:
            with engine.begin() as conexao:
                conexao.execute(text("ALTER TABLE movimentacoes_estoque ADD COLUMN responsavel VARCHAR(180) NULL"))

    if "teste_gratis_ate" not in colunas:
        with engine.begin() as conexao:
            if engine.dialect.name == "postgresql":
                conexao.execute(text("ALTER TABLE lojas ADD COLUMN IF NOT EXISTS teste_gratis_ate TIMESTAMP NULL"))
            else:
                conexao.execute(text("ALTER TABLE lojas ADD COLUMN teste_gratis_ate TIMESTAMP NULL"))

    if "ultima_atividade" not in colunas:
        with engine.begin() as conexao:
            if engine.dialect.name == "postgresql":
                conexao.execute(text("ALTER TABLE lojas ADD COLUMN IF NOT EXISTS ultima_atividade TIMESTAMP NULL"))
            else:
                conexao.execute(text("ALTER TABLE lojas ADD COLUMN ultima_atividade TIMESTAMP NULL"))
    # Registra aceite dos termos e ciência da política em novos cadastros.
    for nome_coluna in ("termos_aceitos_em", "privacidade_informada_em"):
        if nome_coluna not in colunas:
            with engine.begin() as conexao:
                if engine.dialect.name == "postgresql":
                    conexao.execute(text(f"ALTER TABLE lojas ADD COLUMN IF NOT EXISTS {nome_coluna} TIMESTAMP NULL"))
                else:
                    conexao.execute(text(f"ALTER TABLE lojas ADD COLUMN {nome_coluna} TIMESTAMP NULL"))



@app.get("/")
def raiz(request: Request):
    return templates.TemplateResponse("landing.html", {"request": request})


@app.get("/termos")
def pagina_termos(request: Request):
    return templates.TemplateResponse("termos.html", {"request": request})


@app.get("/privacidade")
def pagina_privacidade(request: Request):
    return templates.TemplateResponse("privacidade.html", {"request": request})


@app.get("/cookies")
def pagina_cookies(request: Request):
    return templates.TemplateResponse("cookies.html", {"request": request})


@app.get("/reembolso")
def pagina_reembolso(request: Request):
    return templates.TemplateResponse("reembolso.html", {"request": request})


@app.get("/boas-vindas")
def pagina_boas_vindas(request: Request):
    return templates.TemplateResponse("onboarding.html", {"request": request})


@app.get("/login")
def pagina_login(request: Request):
    return templates.TemplateResponse("login.html", {"request": request})


@app.get("/recuperar-senha")
def pagina_recuperar_senha(request: Request):
    return templates.TemplateResponse("recuperar_senha.html", {"request": request})


@app.get("/redefinir-senha")
def pagina_redefinir_senha(request: Request):
    return templates.TemplateResponse("redefinir_senha.html", {"request": request})


@app.get("/painel")
def pagina_painel(request: Request):
    return templates.TemplateResponse("dashboard.html", {"request": request})


@app.get("/painel/relatorios")
def pagina_relatorios(request: Request):
    return templates.TemplateResponse("relatorios.html", {"request": request})


@app.get("/painel/equipe")
def pagina_equipe(request: Request):
    return templates.TemplateResponse("equipe.html", {"request": request})


@app.get("/login-funcionario")
def pagina_login_funcionario(request: Request):
    return templates.TemplateResponse("login_funcionario.html", {"request": request})


@app.get("/painel/terminal")
def pagina_terminal(request: Request):
    return templates.TemplateResponse("terminal.html", {"request": request})


@app.get("/cadastro")
def pagina_cadastro(request: Request):
    return templates.TemplateResponse("cadastro.html", {"request": request})


@app.get("/painel/categorias")
def pagina_categorias(request: Request):
    return templates.TemplateResponse("categorias.html", {"request": request})


@app.get("/renovar")
def pagina_renovar(request: Request):
    return templates.TemplateResponse("renovar.html", {"request": request})


@app.get("/plano/regularizar")
def pagina_regularizar_plano(request: Request):
    return templates.TemplateResponse("regularizar_plano.html", {"request": request})


@app.get("/assinatura")
def pagina_assinatura(request: Request):
    return templates.TemplateResponse("assinatura.html", {"request": request})


@app.get("/admin")
def pagina_admin(request: Request):
    return templates.TemplateResponse("admin.html", {"request": request})
