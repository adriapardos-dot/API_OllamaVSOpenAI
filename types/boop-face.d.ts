// Permite usar <boop-face> en JSX con sus atributos.
import type { DetailedHTMLProps, HTMLAttributes } from "react"

declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      "boop-face": DetailedHTMLProps<
        HTMLAttributes<HTMLElement>,
        HTMLElement
      > & {
        size?: string
        view?: "2d" | "3d"
        skin?: string
        color?: string
        "eye-color"?: string
        "eye-style"?: "sharp"
        "auto-sleep"?: string
        motion?: "auto" | "reduce" | "full"
        antenna?: "false"
        petting?: "false"
      }
    }
  }
}
