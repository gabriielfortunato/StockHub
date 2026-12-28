"""Compatibilidade com links antigos de assinatura.

O Stokfy não comercializa mais planos pagos: todos os recursos estão
disponíveis gratuitamente. Este endpoint permanece para que clientes
antigos recebam uma resposta clara sem iniciar novas cobranças.
"""
from fastapi import APIRouter, Depends, HTTPException, status

from app.models.loja import Loja
from app.utils.deps import get_loja_atual

router = APIRouter(prefix="/assinatura")


@router.post("/upgrade")
def upgrade_assinatura(loja: Loja = Depends(get_loja_atual)):
    raise HTTPException(
        status_code=status.HTTP_410_GONE,
        detail="O Stokfy agora é 100% gratuito. Todos os recursos já estão liberados para sua conta.",
    )
