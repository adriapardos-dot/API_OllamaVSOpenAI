// Evaluador aritmético seguro (sin eval). Soporta + - * / % ^, paréntesis,
// constantes (pi, e) y funciones comunes: sqrt, abs, round, floor, ceil,
// sin, cos, tan, log (base 10), ln, exp, min, max, pow.

const FUNCS: Record<string, (...a: number[]) => number> = {
  sqrt: Math.sqrt,
  abs: Math.abs,
  round: Math.round,
  floor: Math.floor,
  ceil: Math.ceil,
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  log: Math.log10,
  ln: Math.log,
  exp: Math.exp,
  min: Math.min,
  max: Math.max,
  pow: Math.pow,
}
const CONSTS: Record<string, number> = { pi: Math.PI, e: Math.E }

export function evaluate(expr: string): number {
  const src = expr.replace(/\s+/g, "").replace(/×/g, "*").replace(/÷/g, "/")
  let i = 0

  const peek = () => src[i]
  const eat = (ch: string) => {
    if (src[i] === ch) {
      i++
      return true
    }
    return false
  }

  // expr := term (('+'|'-') term)*
  function parseExpr(): number {
    let v = parseTerm()
    while (true) {
      if (eat("+")) v += parseTerm()
      else if (eat("-")) v -= parseTerm()
      else return v
    }
  }
  // term := factor (('*'|'/'|'%') factor)*
  function parseTerm(): number {
    let v = parseFactor()
    while (true) {
      if (eat("*")) v *= parseFactor()
      else if (eat("/")) v /= parseFactor()
      else if (eat("%")) v %= parseFactor()
      else return v
    }
  }
  // factor := unary ('^' factor)?
  function parseFactor(): number {
    const base = parseUnary()
    return eat("^") ? Math.pow(base, parseFactor()) : base
  }
  function parseUnary(): number {
    if (eat("-")) return -parseUnary()
    if (eat("+")) return parseUnary()
    return parsePrimary()
  }
  function parsePrimary(): number {
    if (eat("(")) {
      const v = parseExpr()
      if (!eat(")")) throw new Error("Falta ')'")
      return v
    }
    const num = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(src.slice(i))
    if (num) {
      i += num[0].length
      return parseFloat(num[0])
    }
    const id = /^[a-z_]+/i.exec(src.slice(i))
    if (id) {
      const name = id[0].toLowerCase()
      i += id[0].length
      if (name in CONSTS) return CONSTS[name]
      const fn = FUNCS[name]
      if (!fn) throw new Error(`Función desconocida: ${name}`)
      if (!eat("(")) throw new Error(`Se esperaba '(' tras ${name}`)
      const args = [parseExpr()]
      while (eat(",")) args.push(parseExpr())
      if (!eat(")")) throw new Error("Falta ')'")
      return fn(...args)
    }
    throw new Error(
      peek()
        ? `Carácter inesperado '${peek()}' en posición ${i}`
        : "Expresión incompleta"
    )
  }

  if (!src) throw new Error("Expresión vacía")
  const result = parseExpr()
  if (i < src.length)
    throw new Error(`Carácter inesperado '${src[i]}' en posición ${i}`)
  return result
}
