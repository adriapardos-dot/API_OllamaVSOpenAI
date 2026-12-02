// Copia BoopFace (node_modules/boopface) a public/vendor/boopface para que el
// navegador lo cargue tal cual. Turbopack no puede empaquetarlo porque carga sus
// skins con import() dinámicos. Se ejecuta solo en "postinstall".
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..")
const origen = join(raiz, "node_modules", "boopface")
const destino = join(raiz, "public", "vendor", "boopface")

if (!existsSync(origen)) {
  console.warn("[boopface] no está instalado; se omite la copia.")
  process.exit(0)
}

rmSync(destino, { recursive: true, force: true })
mkdirSync(destino, { recursive: true })
for (const f of ["boopface.js", "LICENSE", "package.json"]) {
  cpSync(join(origen, f), join(destino, f))
}
cpSync(join(origen, "src"), join(destino, "src"), { recursive: true })
console.log("[boopface] copiado a public/vendor/boopface")
