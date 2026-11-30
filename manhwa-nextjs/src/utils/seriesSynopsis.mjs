/**
 * Returns the text blocks that belong in the manhwa synopsis section.
 *
 * The returned strings are deliberately the original values so callers can
 * render their line breaks and punctuation unchanged. Normalisation is only
 * used to decide whether two values represent the same content.
 */
export function getSeriesSynopsisBlocks(synopsis, description) {
  const hasText = (value) => typeof value === 'string' && value.trim().length > 0
  const normalizeForComparison = (value) => value.trim().replace(/\s+/g, ' ').toLocaleLowerCase()

  const synopsisText = hasText(synopsis) ? synopsis : null
  const descriptionText = hasText(description) ? description : null

  if (!synopsisText && !descriptionText) return []
  if (!synopsisText) return [descriptionText]
  if (!descriptionText) return [synopsisText]

  const normalizedSynopsis = normalizeForComparison(synopsisText)
  const normalizedDescription = normalizeForComparison(descriptionText)

  if (normalizedSynopsis === normalizedDescription) return [synopsisText]
  if (normalizedSynopsis.includes(normalizedDescription)) return [synopsisText]
  if (normalizedDescription.includes(normalizedSynopsis)) return [descriptionText]

  return [synopsisText, descriptionText]
}
