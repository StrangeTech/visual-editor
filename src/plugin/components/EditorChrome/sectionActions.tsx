/** A section's number as the panel and the page's tag show it: its place in the form, from 01. */
export const sectionNumber = (index: number): string => String(index + 1).padStart(2, '0')
