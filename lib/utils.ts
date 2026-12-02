// utils — de glasscn (https://glasscn-components.vercel.app, licencia MIT,
// github.com/kostyniuk/glasscn-components). Copiado de su registro shadcn.

import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
