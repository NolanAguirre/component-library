// Preserve renderer source positions for DOM highlighting without changing speech text.
const speechSourcePositions = () => tree => {
  const visit = node => {
    if (!node.children) return
    node.children = node.children.map(child => {
      const start = child.position?.start?.offset
      const end = child.position?.end?.offset
      if (child.type === 'text' && Number.isInteger(start) && Number.isInteger(end)) {
        return {
          type: 'element',
          tagName: 'span',
          properties: { 'data-speech-start': start, 'data-speech-end': end },
          children: [child],
        }
      }
      visit(child)
      return child
    })
  }
  visit(tree)
}

export default speechSourcePositions
