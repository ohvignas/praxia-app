import type { SVGProps } from "react";
import { cn } from "@/lib/cn";

// Logo de Praxia = logo NOIR de la charte du site (projet-site/03-charte/logo/logo-noir.svg, viewBox 0 0 185 64) :
// carré arrondi (rx 7 sur 32) au ¶ évidé, puis le mot « Praxia » (tracé vectoriel de la charte, arrondi au 1/100).
// Une seule encre, `currentColor` (par défaut `text-foreground`) : noir en clair, blanc en sombre. Le ¶ est un trou
// (fill-rule evenodd) et laisse voir le fond, comme `logo-blanc.svg` sur fond sombre. Règles d'usage : DESIGN.md « Logo ».

/** Carré 32 × 32 et ¶ évidé (un seul tracé, evenodd). */
export const PRAXIA_MARK_PATH = "M7 0H25A7 7 0 0 1 32 7V25A7 7 0 0 1 25 32H7A7 7 0 0 1 0 25V7A7 7 0 0 1 7 0ZM14 6H23V26H20V9H17V26H14V16A5 5 0 0 1 14 6Z";

/** Mot « Praxia » dans le repère 185 × 64 de la charte (symbole à l'échelle 2, de 0 à 64). */
const PRAXIA_WORDMARK_PATH =
  "M84.58 44.8V19.2H94.15Q97.09 19.2 99.1 20.3Q101.11 21.4 102.14 23.31Q103.17 25.23 103.17 27.67Q103.17 30.13 102.13 32.04Q101.09 33.96 99.06 35.05Q97.03 36.14 94.08 36.14H89.16V44.8ZM89.16 32.36H93.48Q96.07 32.36 97.27 31.04Q98.48 29.71 98.48 27.67Q98.48 25.63 97.27 24.34Q96.07 23.05 93.44 23.05H89.16ZM106.19 44.8V25.59H110.52V28.8H110.72Q111.24 27.14 112.53 26.24Q113.82 25.33 115.47 25.33Q116.32 25.33 117.1 25.45V29.56Q116.82 29.49 116.2 29.41Q115.59 29.34 114.98 29.34Q113.11 29.34 111.88 30.5Q110.65 31.66 110.65 33.49V44.8ZM124.64 45.2Q122.82 45.2 121.36 44.53Q119.89 43.87 119.05 42.58Q118.21 41.3 118.21 39.41Q118.21 37.24 119.27 36.05Q120.32 34.85 122 34.31Q123.67 33.77 125.53 33.58Q128.04 33.31 129.16 33.07Q130.27 32.84 130.27 31.85V31.76Q130.27 30.35 129.41 29.57Q128.55 28.79 126.92 28.79Q125.24 28.79 124.24 29.53Q123.25 30.26 122.9 31.21L118.76 30.37Q119.6 27.82 121.81 26.59Q124.02 25.35 126.9 25.35Q128.26 25.35 129.65 25.67Q131.03 25.99 132.18 26.73Q133.33 27.48 134.04 28.76Q134.74 30.04 134.74 31.97V44.8H130.46V42.15H130.29Q129.65 43.39 128.26 44.29Q126.87 45.2 124.64 45.2ZM125.79 41.88Q127.85 41.88 129.08 40.69Q130.31 39.51 130.31 37.91V35.64Q130 35.88 129.21 36.06Q128.42 36.24 127.53 36.37Q126.65 36.5 126.06 36.59Q124.55 36.79 123.55 37.41Q122.54 38.03 122.54 39.35Q122.54 40.59 123.45 41.23Q124.36 41.88 125.79 41.88ZM137.09 44.8 143.45 34.94 137.47 25.59H142.38L144.34 28.86Q144.91 29.84 145.38 30.77Q145.85 31.71 146.3 32.6Q146.75 31.71 147.21 30.76Q147.67 29.82 148.26 28.86L150.28 25.59H155.1L149.01 35.04L155.39 44.8H150.51L148.14 40.95Q147.57 40.01 147.1 39.09Q146.63 38.17 146.18 37.29Q145.75 38.17 145.3 39.09Q144.86 40.01 144.29 40.95L141.92 44.8ZM157.74 44.8V25.59H162.21V44.8ZM159.97 22.88Q158.91 22.88 158.14 22.16Q157.38 21.45 157.38 20.42Q157.38 19.41 158.14 18.69Q158.91 17.98 159.97 17.98Q161.05 17.98 161.82 18.69Q162.58 19.41 162.58 20.42Q162.58 21.45 161.82 22.16Q161.05 22.88 159.97 22.88ZM171.43 45.2Q169.61 45.2 168.15 44.53Q166.69 43.87 165.84 42.58Q165 41.3 165 39.41Q165 37.24 166.06 36.05Q167.12 34.85 168.79 34.31Q170.47 33.77 172.32 33.58Q174.83 33.31 175.95 33.07Q177.06 32.84 177.06 31.85V31.76Q177.06 30.35 176.2 29.57Q175.35 28.79 173.71 28.79Q172.03 28.79 171.03 29.53Q170.04 30.26 169.69 31.21L165.55 30.37Q166.39 27.82 168.6 26.59Q170.81 25.35 173.7 25.35Q175.05 25.35 176.44 25.67Q177.82 25.99 178.97 26.73Q180.12 27.48 180.83 28.76Q181.53 30.04 181.53 31.97V44.8H177.25V42.15H177.08Q176.45 43.39 175.05 44.29Q173.66 45.2 171.43 45.2ZM172.58 41.88Q174.64 41.88 175.87 40.69Q177.1 39.51 177.1 37.91V35.64Q176.79 35.88 176 36.06Q175.21 36.24 174.32 36.37Q173.44 36.5 172.85 36.59Q171.34 36.79 170.34 37.41Q169.33 38.03 169.33 39.35Q169.33 40.59 170.24 41.23Q171.15 41.88 172.58 41.88Z";

type BrandLogoProps = Omit<SVGProps<SVGSVGElement>, "children" | "viewBox" | "fill"> & {
  /** `full` : symbole et mot ; `mark` : symbole seul (carré). */
  variant?: "full" | "mark";
  /** À côté du mot « Praxia » déjà écrit : caché aux lecteurs d'écran. */
  decorative?: boolean;
};

export function BrandLogo({ variant = "full", decorative = false, className, ...props }: BrandLogoProps) {
  const a11y = decorative ? { "aria-hidden": true as const } : { role: "img", "aria-label": "Praxia" };
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={variant === "full" ? "0 0 185 64" : "0 0 32 32"}
      fill="currentColor"
      focusable="false"
      {...a11y}
      {...props}
      className={cn("shrink-0 text-foreground", variant === "full" ? "w-auto" : null, className)}
    >
      {variant === "full" ? (
        <>
          <path fillRule="evenodd" transform="scale(2)" d={PRAXIA_MARK_PATH} />
          <path d={PRAXIA_WORDMARK_PATH} />
        </>
      ) : (
        <path fillRule="evenodd" d={PRAXIA_MARK_PATH} />
      )}
    </svg>
  );
}
