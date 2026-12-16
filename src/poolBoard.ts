/** Sheet names are stored in capitals. The public board uses ordinary names. */
export function poolPlayerLabel(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(' ')
}
