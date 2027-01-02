// Colors as `#rrggbb`: mixing, contrast, and the smallest change that makes one readable. Pure.

type Rgb = readonly [number, number, number];

const HEX = /^#[0-9a-f]{6}$/;

/** `text` as `#rrggbb` in lower case, also from `#rgb` and without the `#`; undefined: no color. */
export function hexOf(text: string): string | undefined {
	const bare = text.trim().toLowerCase().replace(/^#/, "");
	const long = bare.length === 3 ? [...bare].map((digit) => digit + digit).join("") : bare;
	return HEX.test(`#${long}`) ? `#${long}` : undefined;
}

function rgbOf(hex: string): Rgb {
	const value = Number.parseInt(hex.slice(1), 16);
	return [value >> 16, (value >> 8) & 0xff, value & 0xff];
}

export function rgbHex(rgb: Rgb): string {
	return `#${rgb
		.map((part) =>
			Math.round(Math.min(255, Math.max(0, part)))
				.toString(16)
				.padStart(2, "0"),
		)
		.join("")}`;
}

/** `from` with `share` (0 to 1) of `to` in it. */
export function mix(from: string, to: string, share: number): string {
	const a = rgbOf(from);
	const b = rgbOf(to);
	const part = (at: 0 | 1 | 2) => a[at] + (b[at] - a[at]) * share;
	return rgbHex([part(0), part(1), part(2)]);
}

/** `hex` with an opacity from 0 to 1. */
export function alpha(hex: string, opacity: number): string {
	return `${hex}${Math.round(opacity * 255)
		.toString(16)
		.padStart(2, "0")}`;
}

/** WCAG's relative luminance, 0 to 1. */
export function luminance(hex: string): number {
	const part = (value: number) => {
		const share = value / 255;
		return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
	};
	const [r, g, b] = rgbOf(hex);
	return 0.2126 * part(r) + 0.7152 * part(g) + 0.0722 * part(b);
}

/** WCAG's contrast ratio, 1 to 21. */
export function contrast(a: string, b: string): number {
	const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [number, number];
	return (high + 0.05) / (low + 0.05);
}

/** Black or white, whichever is further from `hex`. */
export function opposite(hex: string): string {
	return contrast(hex, "#ffffff") >= contrast(hex, "#000000") ? "#ffffff" : "#000000";
}

const worstOn = (grounds: readonly string[]) => (color: string) =>
	Math.min(...grounds.map((ground) => contrast(color, ground)));

/** `hex` with `share` of black or white in it, whichever leaves it easier to see on every one of `grounds`. */
export function stronger(hex: string, grounds: readonly string[], share: number): string {
	const worst = worstOn(grounds);
	const [light, dark] = [mix(hex, "#ffffff", share), mix(hex, "#000000", share)];
	return worst(light) >= worst(dark) ? light : dark;
}

/** `hex`, moved no further than needed toward black or white to reach `ratio` on every one of `grounds`. */
export function readable(hex: string, grounds: readonly string[], ratio: number): string {
	const worst = worstOn(grounds);
	if (worst(hex) >= ratio) return hex;
	const end = worst("#ffffff") >= worst("#000000") ? "#ffffff" : "#000000";
	for (let share = 0.02; share < 1; share += 0.02) {
		const moved = mix(hex, end, share);
		if (worst(moved) >= ratio) return moved;
	}
	return end;
}
