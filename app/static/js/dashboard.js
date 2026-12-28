/**
 * Painel Stokfy: produtos, movimentações e leitura de códigos de barras.
 */
const token = sessionStorage.getItem("stockhub_token");
if (!token) window.location.href = "/login";

document.getElementById("logout-btn").addEventListener("click", () => {
    sessionStorage.removeItem("stockhub_token");
    window.location.href = "/login";
});

function tratarBloqueioOuDeslogado(resposta) {
    if (resposta.status === 401) {
        sessionStorage.removeItem("stockhub_token");
        window.location.href = "/login";
        return true;
    }
    if (resposta.status === 402) {
        window.location.href = "/renovar";
        return true;
    }
    return false;
}

let planoVencido = false;
async function verificarPlano() {
    const resposta = await fetch("/auth/me", { headers: { Authorization: `Bearer ${token}` } });
    if (resposta.status === 401) {
        sessionStorage.removeItem("stockhub_token");
        window.location.href = "/login";
        return;
    }
    if (!resposta.ok) return;
    const loja = await resposta.json();
    if ((loja.email || "").toLowerCase() === "gfortunato713@gmail.com") {
        const nav = document.querySelector(".topbar__nav");
        if (nav && !document.getElementById("admin-nav-link")) {
            const link = document.createElement("a");
            link.id = "admin-nav-link";
            link.href = "/admin";
            link.className = "topbar__link";
            link.textContent = "Administração";
            nav.appendChild(link);
        }
    }
    if (loja.regularizacao_pendente) {
        window.location.replace("/plano/regularizar");
        return;
    }
    planoVencido = Boolean(loja.plano_vencido);
    if (planoVencido) {
        document.getElementById("plano-vencido-aviso").hidden = false;
        document.getElementById("abrir-modal-btn").disabled = true;
    }
}

function formatarPreco(valor) {
    return Number(valor || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}
let produtosCache = [];

function atualizarResumoEstoque(produtos) {
    const unidades = produtos.reduce((total, produto) => total + Number(produto.quantidade_atual || 0), 0);
    const valor = produtos.reduce((total, produto) => total + Number(produto.preco_custo || 0) * Number(produto.quantidade_atual || 0), 0);
    const baixos = produtos.filter(produto => Number(produto.quantidade_atual || 0) <= Number(produto.estoque_minimo || 0));
    document.getElementById("resumo-produtos").textContent = produtos.length.toLocaleString("pt-BR");
    document.getElementById("resumo-unidades").textContent = unidades.toLocaleString("pt-BR");
    document.getElementById("resumo-valor").textContent = formatarPreco(valor);
    document.getElementById("resumo-baixo").textContent = baixos.length.toLocaleString("pt-BR");
    const banner = document.getElementById("estoque-alerta-banner");
    banner.hidden = baixos.length === 0;
    document.getElementById("estoque-alerta-texto").textContent = baixos.length === 1
        ? "1 produto precisa de reposição."
        : baixos.length + " produtos precisam de reposição.";
}

function criarLinhaProduto(produto) {
    const linha = document.createElement("tr");
    const estoque = Number(produto.quantidade_atual || 0);
    const minimo = Number(produto.estoque_minimo || 0);
    const estoqueBaixo = estoque <= minimo;
    const celulas = [
        { classe: "stock-table__sku", texto: produto.sku || "—" },
        { classe: "stock-table__nome", texto: produto.nome || "Produto sem nome" },
        { classe: "stock-table__preco", texto: formatarPreco(produto.preco_venda) },
    ];
    celulas.forEach(item => {
        const td = document.createElement("td");
        td.className = item.classe;
        td.textContent = item.texto;
        linha.appendChild(td);
    });
    const qtd = document.createElement("td");
    qtd.className = "stock-table__qtd";
    qtd.append(document.createTextNode(estoque.toLocaleString("pt-BR") + " un"));
    if (estoqueBaixo) {
        const badge = document.createElement("span");
        badge.className = "badge-baixo";
        badge.textContent = "Repor estoque";
        qtd.appendChild(badge);
    }
    linha.appendChild(qtd);

    const acoes = document.createElement("td");
    acoes.className = "stock-table__acoes";
    if (planoVencido) {
        acoes.textContent = "Somente leitura";
    } else {
        const criarBotao = (acao, texto, classe) => {
            const botao = document.createElement("button");
            botao.type = "button";
            botao.className = "btn-acao" + (classe ? " " + classe : "");
            botao.dataset.acao = acao;
            botao.dataset.id = produto.id;
            botao.textContent = texto;
            return botao;
        };
        acoes.append(
            criarBotao("movimentar", "Movimentar", "btn-acao--destaque"),
            criarBotao("editar", "Editar", ""),
            criarBotao("arquivar", "Arquivar", ""),
            criarBotao("excluir", "Excluir", "btn-acao--perigo")
        );
    }
    linha.appendChild(acoes);
    return linha;
}

function renderizarProdutos() {
    const tbody = document.getElementById("produtos-tbody");
    const tabela = document.getElementById("produtos-tabela");
    const vazio = document.getElementById("produtos-estado-vazio");
    const contagem = document.getElementById("produtos-contagem");
    const termo = (document.getElementById("produtos-busca")?.value || "").trim().toLocaleLowerCase("pt-BR");
    const filtro = document.getElementById("produtos-filtro")?.value || "todos";
    const ordem = document.getElementById("produtos-ordem")?.value || "nome";
    let filtrados = produtosCache.filter(produto => {
        const texto = [produto.nome, produto.sku, produto.descricao].filter(Boolean).join(" ").toLocaleLowerCase("pt-BR");
        const estoque = Number(produto.quantidade_atual || 0);
        const minimo = Number(produto.estoque_minimo || 0);
        const correspondeBusca = !termo || texto.includes(termo);
        const correspondeFiltro = filtro === "baixo" ? estoque <= minimo
            : filtro === "zerado" ? estoque <= 0
            : filtro === "disponivel" ? estoque > 0
            : true;
        return correspondeBusca && correspondeFiltro;
    });
    filtrados.sort((a, b) => {
        if (ordem === "estoque-asc") return Number(a.quantidade_atual || 0) - Number(b.quantidade_atual || 0);
        if (ordem === "estoque-desc") return Number(b.quantidade_atual || 0) - Number(a.quantidade_atual || 0);
        if (ordem === "preco-desc") return Number(b.preco_venda || 0) - Number(a.preco_venda || 0);
        return String(a.nome || "").localeCompare(String(b.nome || ""), "pt-BR");
    });
    tbody.replaceChildren();
    filtrados.forEach(produto => tbody.appendChild(criarLinhaProduto(produto)));
    tabela.hidden = filtrados.length === 0;
    vazio.hidden = filtrados.length !== 0;
    vazio.querySelector(".state-message__title").textContent = produtosCache.length === 0
        ? "Nenhum produto cadastrado ainda"
        : "Nenhum produto encontrado";
    vazio.querySelector(".state-message__sub").textContent = produtosCache.length === 0
        ? 'Clique em "+ Novo produto" para cadastrar o primeiro.'
        : "Tente alterar a busca ou os filtros para encontrar seu produto.";
    contagem.textContent = filtrados.length === produtosCache.length
        ? (produtosCache.length === 1 ? "1 produto cadastrado" : produtosCache.length + " produtos cadastrados")
        : filtrados.length + " de " + produtosCache.length + " produtos";
}

async function carregarProdutosArquivados() {
    const lista = document.getElementById("produtos-arquivados-lista");
    const vazio = document.getElementById("produtos-arquivados-vazio");
    if (!lista || !vazio) return;
    lista.replaceChildren();
    try {
        const resposta = await fetch("/produtos/arquivados", {
            headers: { Authorization: `Bearer ${token}` }
        });
        if (tratarBloqueioOuDeslogado(resposta)) return;
        if (!resposta.ok) throw new Error("Não foi possível carregar os produtos arquivados.");
        const arquivados = await resposta.json();
        const resumoArquivados = document.getElementById("resumo-arquivados");
        if (resumoArquivados) resumoArquivados.textContent = arquivados.length.toLocaleString("pt-BR");
        vazio.hidden = arquivados.length !== 0;
        arquivados.forEach(produto => {
            const linha = document.createElement("div");
            linha.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid #eee;flex-wrap:wrap";
            const nome = document.createElement("span");
            nome.textContent = produto.nome + (produto.sku ? " · " + produto.sku : "");
            const acoes = document.createElement("div");
            acoes.style.cssText = "display:flex;gap:8px;align-items:center;flex-wrap:wrap";
            const reativar = document.createElement("button");
            reativar.type = "button";
            reativar.className = "btn-ghost";
            reativar.textContent = "Reativar";
            reativar.dataset.reativarProduto = produto.id;
            const excluir = document.createElement("button");
            excluir.type = "button";
            excluir.className = "btn-acao btn-acao--perigo";
            excluir.textContent = "Excluir";
            excluir.dataset.excluirArquivado = produto.id;
            acoes.append(reativar, excluir);
            linha.append(nome, acoes);
            lista.appendChild(linha);
        });
    } catch (falha) {
        vazio.hidden = false;
        vazio.textContent = falha.message;
    }
}

document.getElementById("toggle-arquivados-btn")?.addEventListener("click", async evento => {
    const wrap = document.getElementById("produtos-arquivados-wrap");
    const abrir = wrap.hidden;
    wrap.hidden = !abrir;
    evento.currentTarget.setAttribute("aria-expanded", String(abrir));
    evento.currentTarget.textContent = abrir ? "Ocultar produtos arquivados" : "Ver produtos arquivados";
    if (abrir) await carregarProdutosArquivados();
});

document.getElementById("produtos-arquivados-lista")?.addEventListener("click", async evento => {
    const botaoReativar = evento.target.closest("button[data-reativar-produto]");
    const botaoExcluir = evento.target.closest("button[data-excluir-arquivado]");
    if (!botaoReativar && !botaoExcluir) return;

    const botao = botaoReativar || botaoExcluir;
    const id = Number(botao.dataset.reativarProduto || botao.dataset.excluirArquivado);

    if (botaoExcluir) {
        const linha = botao.closest("div");
        const nome = linha?.querySelector("span")?.textContent || "este produto";
        if (!window.confirm(`Tem certeza que deseja excluir permanentemente "${nome}"? Essa ação não pode ser desfeita e os dados do produto serão apagados.`)) return;
        botao.disabled = true;
        botao.textContent = "Excluindo...";
        try {
            const resposta = await fetch(`/produtos/${id}`, {
                method: "DELETE",
                headers: { Authorization: `Bearer ${token}` }
            });
            if (tratarBloqueioOuDeslogado(resposta)) return;
            if (!resposta.ok) {
                const dados = await resposta.json().catch(() => ({}));
                throw new Error(dados.detail || "Não foi possível excluir o produto.");
            }
            await carregarProdutosArquivados();
        } catch (falha) {
            alert(falha.message);
            botao.disabled = false;
            botao.textContent = "Excluir";
        }
        return;
    }

    botaoReativar.disabled = true;
    botaoReativar.textContent = "Reativando...";
    try {
        const resposta = await fetch(`/produtos/${id}/reativar`, {
            method: "POST",
            headers: { Authorization: `Bearer ${token}` }
        });
        if (tratarBloqueioOuDeslogado(resposta)) return;
        const dados = await resposta.json().catch(() => ({}));
        if (!resposta.ok) throw new Error(dados.detail || "Não foi possível reativar o produto.");
        await Promise.all([carregarProdutos(), carregarProdutosArquivados()]);
    } catch (falha) {
        alert(falha.message);
        botaoReativar.disabled = false;
        botaoReativar.textContent = "Reativar";
    }
});

async function carregarProdutos() {
    const carregando = document.getElementById("produtos-estado-carregando");
    const vazio = document.getElementById("produtos-estado-vazio");
    const erro = document.getElementById("produtos-estado-erro");
    const tabela = document.getElementById("produtos-tabela");
    carregando.hidden = false; vazio.hidden = true; erro.hidden = true; tabela.hidden = true;
    try {
        const resposta = await fetch("/produtos", { headers: { Authorization: `Bearer ${token}` } });
        if (tratarBloqueioOuDeslogado(resposta)) return;
        if (!resposta.ok) throw new Error("Falha ao buscar produtos");
        produtosCache = await resposta.json();
        carregando.hidden = true;
        atualizarResumoEstoque(produtosCache);
        renderizarProdutos();
    } catch (falha) {
        carregando.hidden = true;
        erro.hidden = false;
    }
}

["produtos-busca", "produtos-filtro", "produtos-ordem"].forEach(id => {
    const controle = document.getElementById(id);
    if (controle) controle.addEventListener(id === "produtos-busca" ? "input" : "change", renderizarProdutos);
});

const overlay = document.getElementById("modal-overlay");
const form = document.getElementById("produto-form");
const formErro = document.getElementById("produto-form-error");
const selectCategoria = document.getElementById("produto-categoria");
const modalTitulo = document.getElementById("modal-titulo");
const botaoSalvar = document.getElementById("salvar-produto-btn");
const barcodeFeedback = document.getElementById("barcode-feedback");
const barcodeManual = document.getElementById("barcode-manual");
const barcodeReaderWrap = document.getElementById("barcode-reader-wrap");
let produtoEmEdicaoId = null;
let leitorCodigo = null;
let leitorControles = null;
let scannerAtivo = false;
let barcodeStream = null;
let barcodeScanTimer = null;
let barcodeDetector = null;

async function carregarCategoriasNoSelect(categoriaSelecionadaId) {
    try {
        const resposta = await fetch("/categorias", { headers: { Authorization: `Bearer ${token}` } });
        if (!resposta.ok) return;
        const categorias = await resposta.json();
        selectCategoria.innerHTML = '<option value="">Sem categoria</option>';
        categorias.forEach(categoria => {
            const opcao = document.createElement("option");
            opcao.value = categoria.id;
            opcao.textContent = categoria.nome;
            if (categoriaSelecionadaId && categoria.id === categoriaSelecionadaId) opcao.selected = true;
            selectCategoria.appendChild(opcao);
        });
    } catch (_) {}
}

function abrirModalNovoProduto() {
    produtoEmEdicaoId = null;
    formErro.hidden = true;
    form.reset();
    barcodeFeedback.textContent = "";
    barcodeReaderWrap.hidden = true;
    modalTitulo.textContent = "Novo produto";
    botaoSalvar.textContent = "Salvar produto";
    carregarCategoriasNoSelect(null);
    overlay.classList.add("is-open");
}

function abrirModalEditarProduto(produto) {
    produtoEmEdicaoId = produto.id;
    formErro.hidden = true;
    barcodeFeedback.textContent = "";
    modalTitulo.textContent = "Editar produto";
    botaoSalvar.textContent = "Salvar alterações";
    document.getElementById("produto-nome").value = produto.nome;
    document.getElementById("produto-sku").value = produto.sku || "";
    document.getElementById("produto-descricao").value = produto.descricao || "";
    document.getElementById("produto-preco-custo").value = produto.preco_custo;
    document.getElementById("produto-preco-venda").value = produto.preco_venda;
    document.getElementById("produto-estoque-minimo").value = produto.estoque_minimo;
    barcodeManual.value = produto.sku || "";
    carregarCategoriasNoSelect(produto.categoria_id);
    overlay.classList.add("is-open");
}

async function encerrarLeitor() {
    scannerAtivo = false;
    if (barcodeScanTimer) {
        clearTimeout(barcodeScanTimer);
        barcodeScanTimer = null;
    }
    const controles = leitorControles;
    const leitor = leitorCodigo;
    leitorControles = null;
    leitorCodigo = null;
    barcodeDetector = null;
    if (controles) {
        try { controles.stop(); } catch (_) {}
    }
    if (leitor) {
        try { leitor.reset(); } catch (_) {}
    }
    if (barcodeStream) {
        barcodeStream.getTracks().forEach(track => track.stop());
        barcodeStream = null;
    }
    const video = document.getElementById("barcode-video");
    if (video) {
        if (video.srcObject && video.srcObject.getTracks) {
            video.srcObject.getTracks().forEach(track => track.stop());
        }
        video.srcObject = null;
    }
    barcodeReaderWrap.hidden = true;
}

async function buscarCodigoBarras(codigo) {
    const numero = String(codigo || "").replace(/\D/g, "");
    barcodeFeedback.textContent = "";
    if (!/^\d{8,14}$/.test(numero)) {
        barcodeFeedback.textContent = "Digite um código numérico válido, com 8 a 14 dígitos.";
        return;
    }
    barcodeManual.value = numero;
    document.getElementById("produto-sku").value = numero;
    barcodeFeedback.textContent = "Consultando base de produtos...";
    try {
        const resposta = await fetch(`/produtos/buscar-codigo/${encodeURIComponent(numero)}`, {
            headers: { Authorization: `Bearer ${token}` }
        });
        if (tratarBloqueioOuDeslogado(resposta)) return;
        const dados = await resposta.json().catch(() => ({}));
        if (!resposta.ok) throw new Error(dados.detail || "Não foi possível consultar o código.");
        if (!dados.encontrado) {
            barcodeFeedback.textContent = "Código lido, mas não encontrado na base. Preencha o nome manualmente; o código já foi colocado no cadastro.";
            return;
        }
        document.getElementById("produto-nome").value = dados.nome || "";
        document.getElementById("produto-descricao").value = dados.descricao || "";
        barcodeFeedback.textContent = "Produto encontrado! Confira os dados, informe preços e estoque e salve.";
    } catch (falha) {
        barcodeFeedback.textContent = falha.message || "Falha na consulta. Você pode preencher os dados manualmente.";
    }
}

async function iniciarLeitor() {
    const video = document.getElementById("barcode-video");
    barcodeReaderWrap.hidden = false;
    barcodeFeedback.textContent = "Preparando câmera e ajustando foco...";
    try {
        const formatosDesejados = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "itf"];
        const constraints = {
            audio: false,
            video: {
                facingMode: { ideal: "environment" },
                width: { ideal: 1920 },
                height: { ideal: 1080 },
                frameRate: { ideal: 30, max: 30 }
            }
        };

        // Prefere o detector nativo do navegador quando ele oferece formatos EAN/UPC.
        let formatosNativos = [];
        if ("BarcodeDetector" in window && typeof BarcodeDetector.getSupportedFormats === "function") {
            try {
                const suportados = await BarcodeDetector.getSupportedFormats();
                formatosNativos = formatosDesejados.filter(formato => suportados.includes(formato));
            } catch (_) {}
        }

        scannerAtivo = true;
        if (formatosNativos.length) {
            barcodeDetector = new BarcodeDetector({ formats: formatosNativos });
            barcodeStream = await navigator.mediaDevices.getUserMedia(constraints);
            video.srcObject = barcodeStream;
            video.setAttribute("playsinline", "");
            video.muted = true;
            await video.play();

            // Solicita foco contínuo quando o dispositivo oferece esse controle.
            const track = barcodeStream.getVideoTracks()[0];
            if (track && track.applyConstraints) {
                try {
                    await track.applyConstraints({ advanced: [{ focusMode: "continuous" }] });
                } catch (_) {}
            }

            let ultimaMensagem = 0;
            const analisarQuadro = async () => {
                if (!scannerAtivo || !barcodeDetector || video.readyState < 2) return;
                try {
                    const codigos = await barcodeDetector.detect(video);
                    if (codigos.length && codigos[0].rawValue) {
                        const codigoLido = codigos[0].rawValue;
                        scannerAtivo = false;
                        await encerrarLeitor();
                        await buscarCodigoBarras(codigoLido);
                        return;
                    }
                } catch (erro) {
                    console.warn("Falha ao analisar quadro do código de barras:", erro);
                }
                const agora = Date.now();
                if (agora - ultimaMensagem > 5000) {
                    barcodeFeedback.textContent = "Analisando imagem... mantenha o código inteiro visível e aproxime um pouco.";
                    ultimaMensagem = agora;
                }
                if (scannerAtivo) barcodeScanTimer = setTimeout(analisarQuadro, 180);
            };
            barcodeFeedback.textContent = "Câmera ativa. Analisando imagem...";
            analisarQuadro();
            return;
        }

        // Compatibilidade: se BarcodeDetector não existir ou não ler EAN/UPC, usa ZXing.
        if (!window.ZXing || !ZXing.BrowserMultiFormatReader) {
            throw new Error("Este navegador não oferece BarcodeDetector e o ZXing não carregou.");
        }
        const formatosZXing = [
            ZXing.BarcodeFormat.EAN_13,
            ZXing.BarcodeFormat.EAN_8,
            ZXing.BarcodeFormat.UPC_A,
            ZXing.BarcodeFormat.UPC_E,
            ZXing.BarcodeFormat.CODE_128,
            ZXing.BarcodeFormat.CODE_39,
            ZXing.BarcodeFormat.ITF,
            ZXing.BarcodeFormat.CODABAR
        ].filter(formato => formato !== undefined);
        const dicas = new Map();
        dicas.set(ZXing.DecodeHintType.POSSIBLE_FORMATS, formatosZXing);
        dicas.set(ZXing.DecodeHintType.TRY_HARDER, true);
        leitorCodigo = new ZXing.BrowserMultiFormatReader(dicas, 150);
        leitorControles = await leitorCodigo.decodeFromConstraints(constraints, video, async (resultado, erro) => {
            if (!scannerAtivo || !resultado) return;
            const codigoLido = resultado.getText();
            scannerAtivo = false;
            await encerrarLeitor();
            await buscarCodigoBarras(codigoLido);
        });
        barcodeFeedback.textContent = "Câmera ativa. Analisando imagem...";
    } catch (falha) {
        await encerrarLeitor();
        barcodeFeedback.textContent = falha.message || "Não foi possível iniciar a leitura. Confira a permissão da câmera.";
        console.error("Erro ao iniciar leitor de código de barras:", falha);
    }
}
document.getElementById("abrir-leitor-btn").addEventListener("click", iniciarLeitor);
document.getElementById("fechar-leitor-btn").addEventListener("click", encerrarLeitor);
document.getElementById("buscar-codigo-btn").addEventListener("click", () => buscarCodigoBarras(barcodeManual.value));
barcodeManual.addEventListener("keydown", evento => {
    if (evento.key === "Enter") {
        evento.preventDefault();
        buscarCodigoBarras(barcodeManual.value);
    }
});

async function fecharModal() {
    await encerrarLeitor();
    overlay.classList.remove("is-open");
}
document.getElementById("abrir-modal-btn").addEventListener("click", abrirModalNovoProduto);
document.getElementById("fechar-modal-btn").addEventListener("click", fecharModal);
document.getElementById("cancelar-modal-btn").addEventListener("click", fecharModal);
overlay.addEventListener("click", evento => { if (evento.target === overlay) fecharModal(); });

form.addEventListener("submit", async evento => {
    evento.preventDefault();
    formErro.hidden = true;
    const dados = {
        nome: document.getElementById("produto-nome").value,
        sku: document.getElementById("produto-sku").value || null,
        descricao: document.getElementById("produto-descricao").value || null,
        preco_custo: parseFloat(document.getElementById("produto-preco-custo").value) || 0,
        preco_venda: parseFloat(document.getElementById("produto-preco-venda").value) || 0,
        estoque_minimo: parseInt(document.getElementById("produto-estoque-minimo").value) || 0,
        categoria_id: selectCategoria.value ? parseInt(selectCategoria.value) : null
    };
    const estaEditando = produtoEmEdicaoId !== null;
    const url = estaEditando ? `/produtos/${produtoEmEdicaoId}` : "/produtos";
    botaoSalvar.disabled = true;
    botaoSalvar.textContent = "Salvando...";
    try {
        const resposta = await fetch(url, {
            method: estaEditando ? "PUT" : "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
            body: JSON.stringify(dados)
        });
        if (tratarBloqueioOuDeslogado(resposta)) return;
        if (!resposta.ok) {
            const detalhe = await resposta.json().catch(() => null);
            throw new Error(detalhe?.detail || "Não foi possível salvar o produto. Confira os dados.");
        }
        await fecharModal();
        verificarPlano().then(carregarProdutos);
    } catch (falha) {
        formErro.textContent = falha.message;
        formErro.hidden = false;
    } finally {
        botaoSalvar.disabled = false;
        botaoSalvar.textContent = estaEditando ? "Salvar alterações" : "Salvar produto";
    }
});

// Movimentação de estoque
const movOverlay = document.getElementById("mov-overlay");
const movForm = document.getElementById("mov-form");
const movFormErro = document.getElementById("mov-form-error");
const movProdutoNome = document.getElementById("mov-produto-nome");
const movSalvarBtn = document.getElementById("mov-salvar-btn");
let produtoEmMovimentacaoId = null;

function abrirModalMovimentacao(produto) {
    produtoEmMovimentacaoId = produto.id;
    movFormErro.hidden = true;
    movForm.reset();
    movProdutoNome.textContent = `${produto.nome} — estoque atual: ${produto.quantidade_atual} un`;
    movOverlay.classList.add("is-open");
}
function fecharModalMovimentacao() { movOverlay.classList.remove("is-open"); }
document.getElementById("mov-fechar-btn").addEventListener("click", fecharModalMovimentacao);
document.getElementById("mov-cancelar-btn").addEventListener("click", fecharModalMovimentacao);
movOverlay.addEventListener("click", evento => { if (evento.target === movOverlay) fecharModalMovimentacao(); });

movForm.addEventListener("submit", async evento => {
    evento.preventDefault();
    movFormErro.hidden = true;
    const dados = {
        produto_id: produtoEmMovimentacaoId,
        tipo: document.getElementById("mov-tipo").value,
        quantidade: parseInt(document.getElementById("mov-quantidade").value),
        motivo: document.getElementById("mov-motivo").value || null
    };
    movSalvarBtn.disabled = true;
    movSalvarBtn.textContent = "Salvando...";
    try {
        const resposta = await fetch("/movimentacoes", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
            body: JSON.stringify(dados)
        });
        if (tratarBloqueioOuDeslogado(resposta)) return;
        if (!resposta.ok) {
            const detalhe = await resposta.json().catch(() => null);
            throw new Error(detalhe?.detail || "Não foi possível registrar a movimentação.");
        }
        fecharModalMovimentacao();
        carregarProdutos();
    } catch (falha) {
        movFormErro.textContent = falha.message;
        movFormErro.hidden = false;
    } finally {
        movSalvarBtn.disabled = false;
        movSalvarBtn.textContent = "Confirmar";
    }
});

// Ações da tabela
document.getElementById("produtos-tbody").addEventListener("click", async evento => {
    const botao = evento.target.closest("button[data-acao]");
    if (!botao) return;
    const id = parseInt(botao.dataset.id);
    const produto = produtosCache.find(p => p.id === id);
    if (botao.dataset.acao === "movimentar") {
        if (produto) abrirModalMovimentacao(produto);
        return;
    }
    if (botao.dataset.acao === "editar") {
        if (produto) abrirModalEditarProduto(produto);
        return;
    }
    if (botao.dataset.acao === "arquivar") {
        const nome = produto ? produto.nome : "este produto";
        if (!window.confirm(`Deseja arquivar "${nome}"? Ele continuará salvo e poderá ser reativado depois.`)) return;
        botao.disabled = true;
        botao.textContent = "Arquivando...";
        try {
            const resposta = await fetch(`/produtos/${id}/arquivar`, {
                method: "POST",
                headers: { Authorization: `Bearer ${token}` }
            });
            if (tratarBloqueioOuDeslogado(resposta)) return;
            const dados = await resposta.json().catch(() => ({}));
            if (!resposta.ok) throw new Error(dados.detail || "Não foi possível arquivar o produto.");
            await Promise.all([carregarProdutos(), carregarProdutosArquivados()]);
        } catch (falha) {
            alert(falha.message);
            botao.disabled = false;
            botao.textContent = "Arquivar";
        }
        return;
    }
    if (botao.dataset.acao === "excluir") {
        const nome = produto ? produto.nome : "este produto";
        if (!window.confirm(`Tem certeza que deseja excluir "${nome}"? Essa ação não pode ser desfeita.`)) return;
        try {
            const resposta = await fetch(`/produtos/${id}`, {
                method: "DELETE", headers: { Authorization: `Bearer ${token}` }
            });
            if (tratarBloqueioOuDeslogado(resposta)) return;
            if (!resposta.ok) throw new Error("Não foi possível excluir o produto.");
            carregarProdutos();
        } catch (falha) { alert(falha.message); }
    }
});

verificarPlano().then(async () => {
    await Promise.all([carregarProdutos(), carregarProdutosArquivados()]);
});
