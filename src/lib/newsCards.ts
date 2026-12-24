/** Publicação do NVU News (o mesmo formato livre que a tela usa). */
type NewsPost = any;

/** Os colocados da classificação de uma publicação (empresas ou motoristas). */
export function newsRankingEntries(post: NewsPost, entity: "empresa" | "motorista"): NewsPost[] {
  return entity === "empresa"
    ? (Array.isArray(post?.topEmpresas) ? post.topEmpresas : [])
    : (Array.isArray(post?.topMotoristas) ? post.topMotoristas : []);
}

/** De quem é a classificação da publicação: motoristas quando ela diz, ou quando só traz motoristas. */
export function newsPostEntity(post: NewsPost): "empresa" | "motorista" {
  return post?.entidade === "motorista" || (
    !post?.entidade && Array.isArray(post?.topMotoristas) && post.topMotoristas.length > 0
  ) ? "motorista" : "empresa";
}

/**
 * B159: quantos cartões uma publicação ocupa na lista (o mesmo critério do desenho da tela): um comunicado, uma empresa
 * aprovada ou um destaque é 1; o destaque com disputa leva também o cartão da classificação (2).
 */
export function newsCardCount(post: NewsPost, section: string): number {
  if (section !== "noticias" || post?.tipo === "empresa_aprovada") return 1;
  return newsRankingEntries(post, newsPostEntity(post)).length > 1 ? 2 : 1;
}
