/** The Ribs House logo, redrawn as clean flat shapes so it stays sharp at any size. */

/** RIBS HOUSE as strokes, 180 high: straight stems and round corners. */
const NAME = [
  // R I B S
  "M20 4.5V185.5M20 22H46Q70 22 70 46V70Q70 94 46 94H20M44 94L77 194",
  "M118 4.5V185.5",
  "M176 4.5V185.5M176 22H202Q224 22 224 44V68Q224 90 202 90H176M202 90Q228 90 228 114V144Q228 168 204 168H176",
  "M328 66V46Q328 22 304 22Q280 22 280 46V56C280 92 328 94 328 132V144Q328 168 304 168Q280 168 280 144V124",
  // H O U S E
  "M430 4.5V185.5M484 4.5V185.5M430 93H484",
  "M538 48Q538 22 564 22Q590 22 590 48V142Q590 168 564 168Q538 168 538 142Z",
  "M644 4.5V142Q644 168 670 168Q696 168 696 142V5",
  "M798 66V46Q798 22 774 22Q750 22 750 46V56C750 92 798 94 798 132V144Q798 168 774 168Q750 168 750 144V124",
  "M852 4.5V185.5M852 22H898M852 93H892M852 168H898",
].join("");

/** The brush stroke under the name. */
const BRUSH =
  "M118 262L176 246L150 238L262 222C380 204 560 200 690 214L742 226L716 232L790 240L748 250L818 262L756 272L800 284L736 290L774 304L700 312C560 330 330 332 214 350L142 358L176 344L112 340L158 326L84 318L150 304L100 290L160 280Z";

export function RibsLogo({ name, brush, small, className }: { name: string; brush: string; small: string; className?: string }) {
  return (
    <svg aria-hidden="true" className={className} viewBox="0 0 902 362" xmlns="http://www.w3.org/2000/svg">
      <svg height="181" viewBox="0 4.5 902 181" width="902" y="4.5">
        <path d={NAME} fill="none" stroke={name} strokeWidth="35" />
      </svg>
      <path d={BRUSH} fill={brush} />
      <g fill={small} fontFamily="var(--font-geist-sans)" fontWeight="900">
        <text fontSize="50" fontStyle="italic" textLength="58" transform="rotate(-6 200 306)" x="186" y="306">
          BY
        </text>
        <text fontSize="104" lengthAdjust="spacingAndGlyphs" textLength="430" x="262" y="307">
          THE BREW
        </text>
      </g>
    </svg>
  );
}
