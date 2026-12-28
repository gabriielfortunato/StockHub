"""
Acesso e política de planos do Stokfy.

O produto é totalmente gratuito: todas as contas têm acesso a todos os
recursos, sem limites por quantidade ou vencimento de assinatura.
"""

PLANO_GRATUITO = "gratuito"
# Mantido para compatibilidade com rotas legadas; não é aplicado no plano gratuito atual.
LIMITES_PLANO_GRATUITO = {"produtos": 10, "categorias": 1}
PLANO_PLUS = "plus"  # Mantido apenas para compatibilidade com registros antigos.
PRECO_PLUS_CENTAVOS = 2990  # Mantido para compatibilidade histórica.
DIAS_TESTE_GRATIS = 7  # Mantido para compatibilidade com contas antigas.


def loja_tem_plus(loja) -> bool:
    """Retorna True porque todos os recursos estão liberados para todas as lojas."""
    return True


def loja_bloqueada(loja) -> bool:
    """Nenhuma conta é bloqueada por vencimento de plano."""
    return False
