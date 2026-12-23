// A double row of participants or a single row of larger sponsor marks.
// Balance the last spread instead of repeating institutions or orphaning one.
export function logoPages(size, width, sponsor) {
  const columns = Math.max(2, Math.min(sponsor ? 6 : 8, Math.floor(width / (sponsor ? 168 : 137))))
  const capacity = sponsor ? columns : columns * 2
  const count = Math.max(1, Math.ceil(size / capacity))
  return Array.from({ length: count }, (_, i) => {
    const start = Math.ceil((i * size) / count)
    const end = Math.ceil(((i + 1) * size) / count)
    // Keep a fixed height even when the final spread has fewer emblems.
    const rows = Math.ceil(size / count) > columns ? 2 : 1
    return { start, end, rows, columns: Math.max(1, Math.ceil((end - start) / rows)) }
  })
}
