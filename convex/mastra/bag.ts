import { families, type Family } from '@qed/engine'
export function draw(bag: Family[], previous: Family[], random = Math.random) {
  const names = bag.length ? bag.slice() : (Object.keys(families) as Family[])
  for (let i = names.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[names[i], names[j]] = [names[j], names[i]]
  }
  const index = names.findIndex((f) => !previous.slice(-2).includes(f))
  const [family] = names.splice(index < 0 ? 0 : index, 1)
  return { family, bag: names, assigned: [...previous.slice(-1), family] }
}
