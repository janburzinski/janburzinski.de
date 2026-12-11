export type FlowerKind =
	| 'stem'
	| 'twig'
	| 'leaf'
	| 'vein'
	| 'hatch'
	| 'bud'
	| 'petal-outer'
	| 'petal-mid'
	| 'petal-inner'
	| 'core'
	| 'spiral';

export type FlowerPiece = {
	d: string;
	kind: FlowerKind;
	start: number;
	end: number;
	weight?: number;
};

type Point = [number, number];
type Window = [number, number];
type Cubic = [Point, Point, Point, Point];

export const FLOWER_SIZE = { width: 1000, height: 1000 };
export const STAGE_ONE = { x: 520, y: 440, width: 480, height: 560 };

const CENTER: Point = [250, 190];

function seeded(seed: number) {
	let a = seed;
	return () => {
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

const rand = seeded(23);
const jitter = (amount: number) => (rand() - 0.5) * amount;
const between = (min: number, max: number) => min + rand() * (max - min);

const pt = ([x, y]: Point) => `${x.toFixed(1)} ${y.toFixed(1)}`;
const mid = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

function toWorld(center: Point, [x, y]: Point, angle: number): Point {
	const cos = Math.cos(angle);
	const sin = Math.sin(angle);
	return [center[0] + x * cos - y * sin, center[1] + x * sin + y * cos];
}

function along(curve: Cubic, t: number) {
	const [p0, p1, p2, p3] = curve;
	const u = 1 - t;
	const point: Point = [
		u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
		u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]
	];
	const dx =
		3 * u * u * (p1[0] - p0[0]) + 6 * u * t * (p2[0] - p1[0]) + 3 * t * t * (p3[0] - p2[0]);
	const dy =
		3 * u * u * (p1[1] - p0[1]) + 6 * u * t * (p2[1] - p1[1]) + 3 * t * t * (p3[1] - p2[1]);
	return { point, angle: Math.atan2(dy, dx) };
}

function arcLength(curve: Cubic, to = 1) {
	let total = 0;
	let prev = curve[0];
	for (let i = 1; i <= 40; i++) {
		const { point } = along(curve, (i / 40) * to);
		total += Math.hypot(point[0] - prev[0], point[1] - prev[1]);
		prev = point;
	}
	return total;
}

function quad(p0: Point, c: Point, p1: Point): Cubic {
	const k = 2 / 3;
	return [
		p0,
		[p0[0] + k * (c[0] - p0[0]), p0[1] + k * (c[1] - p0[1])],
		[p1[0] + k * (c[0] - p1[0]), p1[1] + k * (c[1] - p1[1])],
		p1
	];
}

// Hand-drawn lines: resample a clean curve, push each point sideways by a slow
// drift plus a faint tremor, run a bit past the end, and optionally go over it again.
type SketchOptions = { passes?: number; wobble?: number; overshoot?: number; step?: number };

function sample(curves: Cubic[], step: number): Point[] {
	const points: Point[] = [];
	curves.forEach((curve, index) => {
		const count = Math.max(4, Math.ceil(arcLength(curve) / step));
		for (let i = index === 0 ? 0 : 1; i <= count; i++) points.push(along(curve, i / count).point);
	});
	return points;
}

function wander(points: Point[], amount: number): Point[] {
	const waves = [
		{ length: between(40, 90), phase: rand() * Math.PI * 2, gain: between(0.5, 1) },
		{ length: between(16, 32), phase: rand() * Math.PI * 2, gain: between(0.2, 0.5) }
	];
	let travelled = 0;

	return points.map((p, i) => {
		if (i > 0) travelled += Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]);
		const before = points[Math.max(0, i - 1)];
		const after = points[Math.min(points.length - 1, i + 1)];
		const dx = after[0] - before[0];
		const dy = after[1] - before[1];
		const len = Math.hypot(dx, dy) || 1;
		const drift = waves.reduce(
			(sum, w) => sum + Math.sin((travelled / w.length) * Math.PI * 2 + w.phase) * w.gain,
			0
		);
		const offset = drift * amount * 0.8 + jitter(amount * 0.3);
		return [p[0] - (dy / len) * offset, p[1] + (dx / len) * offset];
	});
}

function overshoot(points: Point[], distance: number): Point[] {
	if (distance < 0.3 || points.length < 3) return points;
	const last = points[points.length - 1];
	const before = points[points.length - 3];
	const dx = last[0] - before[0];
	const dy = last[1] - before[1];
	const len = Math.hypot(dx, dy) || 1;
	return [...points, [last[0] + (dx / len) * distance, last[1] + (dy / len) * distance]];
}

function smooth(points: Point[]): string {
	let d = `M${pt(points[0])}`;
	for (let i = 1; i < points.length - 1; i++) {
		d += ` Q${pt(points[i])} ${pt(mid(points[i], points[i + 1]))}`;
	}
	return `${d} L${pt(points[points.length - 1])}`;
}

function sketch(
	curves: Cubic[],
	{ passes = 1, wobble = 1.5, overshoot: run = 3, step = 7 }: SketchOptions = {}
): string {
	const base = sample(curves, step);
	const strokes: string[] = [];

	for (let pass = 0; pass < passes; pass++) {
		let points = wander(base, wobble);
		if (pass > 0) {
			const shift: Point = [jitter(1.6), jitter(1.6)];
			points = points.map(([x, y]) => [x + shift[0], y + shift[1]]);
		}
		strokes.push(smooth(overshoot(points, run * (pass === 0 ? rand() : 0.6 + rand()))));
	}

	return strokes.join(' ');
}

function petal(center: Point, angle: number, length: number, width: number) {
	const L = length * (1 + jitter(0.14));
	const w = width * (1 + jitter(0.18));
	const world = (p: Point) => toWorld(center, p, angle);
	const at = (x: number, y: number) => world([x + jitter(5), y + jitter(5)]);

	const base = world([jitter(2), 0]);
	const tip = world([jitter(L * 0.1), -L]);
	const back = world([jitter(4), jitter(4)]);

	const outline: Cubic[] = [
		[base, at(-w, -L * 0.2), at(-w * 0.9, -L * 0.88), tip],
		[tip, at(w * 0.9, -L * 0.9), at(w, -L * 0.2), back]
	];
	const vein = quad(base, at(0, -L * 0.3), world([jitter(3), -L * 0.62]));

	let hatch = '';
	const strokes = 4;
	for (let k = 0; k < strokes; k++) {
		const u = 0.3 + (0.5 * k) / (strokes - 1);
		const half = 0.7 * w * Math.pow(Math.sin(Math.PI * Math.min(0.98, u + 0.05)), 0.7);
		const from = world([-half * 0.85 + jitter(2), -L * u + jitter(3)]);
		const via = world([-half * 0.5 + jitter(3), -L * u - L * 0.03 + jitter(4)]);
		const to = world([-half * 0.15 + jitter(2), -L * u - L * 0.09 + jitter(3)]);
		hatch += `M${pt(from)} Q${pt(via)} ${pt(to)} `;
	}

	return { outline, vein, hatch: hatch.trim() };
}

function ring(
	center: Point,
	count: number,
	length: number,
	width: number,
	offset: number,
	kind: FlowerKind,
	window: Window,
	details: boolean
): FlowerPiece[] {
	const groups: FlowerPiece[][] = [];
	const span = window[1] - window[0];
	// only a couple of petals are being drawn at any moment
	const duration = Math.min(span * 0.4, (span / count) * 1.7);
	const wobble = 1.7 * Math.min(1, Math.max(0.45, length / 125));
	const passes = kind === 'petal-inner' ? 1 : 2;

	for (let i = 0; i < count; i++) {
		const angle = offset + (i / count) * Math.PI * 2 + jitter(0.12);
		const start = window[0] + ((span - duration) * i) / Math.max(count - 1, 1);
		const { outline, vein, hatch } = petal(center, angle, length, width);
		const group: FlowerPiece[] = [
			{
				d: sketch(outline, { passes, wobble, overshoot: 3 }),
				kind,
				start,
				end: start + duration
			}
		];

		if (details) {
			group.push({
				d: sketch([vein], { wobble: wobble * 0.4, overshoot: 0 }),
				kind: 'vein',
				start: start + duration * 0.5,
				end: start + duration
			});
			if (kind === 'petal-outer') {
				group.push({
					d: hatch,
					kind: 'hatch',
					start: start + duration * 0.75,
					end: start + duration * 1.25
				});
			}
		}

		groups.push(group);
	}

	// petals drawn first sit in front, so later ones come out from behind them
	return groups.reverse().flat();
}

function blob(center: Point, radius: number, count: number): string {
	const points: Point[] = [];
	for (let i = 0; i < count; i++) {
		const a = (i / count) * Math.PI * 2;
		const r = radius + jitter(3);
		points.push([center[0] + Math.cos(a) * r, center[1] + Math.sin(a) * r]);
	}
	let d = `M${pt(mid(points[count - 1], points[0]))}`;
	for (let i = 0; i < count; i++) {
		d += ` Q${pt(points[i])} ${pt(mid(points[i], points[(i + 1) % count]))}`;
	}
	return d;
}

function spiral(center: Point, scale = 1): string {
	let d = '';
	for (let i = 0; i < 30; i++) {
		const theta = i * 0.42;
		const r = (1 + theta * 0.85) * scale + jitter(0.6);
		const p: Point = [center[0] + Math.cos(theta) * r, center[1] + Math.sin(theta) * r];
		d += `${i === 0 ? 'M' : 'L'}${pt(p)} `;
	}
	return d.trim();
}

function leaf(
	base: Point,
	angle: number,
	length: number,
	start: number,
	duration = 0.1
): FlowerPiece[] {
	const w = length * 0.28;
	const cos = Math.cos(angle);
	const sin = Math.sin(angle);
	const at = (x: number, y: number): Point => {
		const px = x + jitter(3);
		const py = y + jitter(3);
		return [base[0] + px * cos - py * sin, base[1] + px * sin + py * cos];
	};

	const tip = at(length, 0);
	const outline: Cubic[] = [
		[base, at(length * 0.25, -w), at(length * 0.7, -w * 0.9), tip],
		[tip, at(length * 0.7, w * 0.9), at(length * 0.25, w), base]
	];
	const vein = quad(base, at(length * 0.5, jitter(3)), at(length * 0.9, 0));

	let hatch = '';
	const strokes = length > 90 ? 5 : 4;
	for (let k = 0; k < strokes; k++) {
		const x = length * (0.22 + (0.5 * k) / (strokes - 1));
		const edge = w * 0.9 * Math.sin(Math.PI * Math.min(0.95, x / length + 0.05));
		const from = at(x, edge * 0.15);
		const via = at(x + length * 0.04, edge * 0.4 + jitter(2));
		const to = at(x + length * 0.1, edge * 0.7);
		hatch += `M${pt(from)} Q${pt(via)} ${pt(to)} `;
	}

	return [
		{
			d: sketch(outline, { passes: 2, wobble: 1.1, overshoot: 2 }),
			kind: 'leaf',
			start,
			end: start + duration
		},
		{
			d: sketch([vein], { wobble: 0.5, overshoot: 0 }),
			kind: 'vein',
			start: start + duration * 0.5,
			end: start + duration * 1.2
		},
		{
			d: hatch.trim(),
			kind: 'hatch',
			start: start + duration * 0.7,
			end: start + duration * 1.4
		}
	];
}

const STEM_A: Cubic = [
	[482, 563],
	[450, 520],
	[330, 500],
	[290, 400]
];
const STEM_B: Cubic = [
	[290, 400],
	[262, 330],
	[262, 270],
	[250, 212]
];
const STEM_WINDOW: Window = [0, 0.3];

// the component eases every stroke with a sine curve; this is its inverse
function reachesAt(fraction: number) {
	return Math.acos(1 - 2 * Math.min(1, Math.max(0, fraction))) / Math.PI;
}

const STEM_LENGTH = arcLength(STEM_A) + arcLength(STEM_B);

function stemReaches(t: number) {
	const [from, to] = STEM_WINDOW;
	return from + (to - from) * reachesAt(arcLength(STEM_A, t) / STEM_LENGTH);
}

const leafC = stemReaches(0.45);
const leafB = stemReaches(0.75);
const leafA = stemReaches(1);

const stem: FlowerPiece[] = [
	{
		d: sketch([STEM_A, STEM_B], { wobble: 1.8, overshoot: 0 }),
		kind: 'stem',
		start: STEM_WINDOW[0],
		end: STEM_WINDOW[1]
	}
];

const leaves: FlowerPiece[] = [
	...leaf([404, 515], 2.88, 97, leafC, 0.12),
	...leaf([290, 400], -2.74, 135, leafA, 0.14),
	...leaf([333, 462], -0.375, 120, leafB, 0.14)
];

const budTwig: Cubic = [
	[292, 398],
	[330, 385],
	[360, 350],
	[372, 322]
];
const budShape: Cubic[] = [
	[
		[372, 322],
		[355, 305],
		[358, 280],
		[374, 266]
	],
	[
		[374, 266],
		[390, 282],
		[394, 306],
		[372, 322]
	]
];

const bud: FlowerPiece[] = [
	{
		d: sketch([budTwig], { wobble: 1.4, overshoot: 0 }),
		kind: 'twig',
		start: leafA,
		end: leafA + 0.12
	},
	{
		d: sketch(budShape, { passes: 2, wobble: 0.9, overshoot: 2 }),
		kind: 'bud',
		start: leafA + 0.1,
		end: leafA + 0.2
	}
];

const flowerHead: FlowerPiece[] = [
	...ring(CENTER, 9, 125, 40, 0, 'petal-outer', [0.3, 0.64], true),
	...ring(CENTER, 8, 88, 30, Math.PI / 8, 'petal-mid', [0.56, 0.84], true),
	...ring(CENTER, 7, 54, 20, 0.2, 'petal-inner', [0.72, 0.92], false),
	{ d: blob(CENTER, 15, 10), kind: 'core', start: 0.88, end: 0.96 },
	{ d: spiral(CENTER), kind: 'spiral', start: 0.92, end: 1 }
];

function vine(curve: Cubic, window: Window, leafLength: number, leafAt: number[]): FlowerPiece[] {
	const [a, b] = window;
	const pieces: FlowerPiece[] = [
		{ d: sketch([curve], { wobble: 2.2, overshoot: 0 }), kind: 'stem', start: a, end: b }
	];

	leafAt.forEach((t, i) => {
		const { point, angle } = along(curve, t);
		const preferred = i % 2 === 0 ? -1 : 1;
		const length = leafLength * (0.8 + rand() * 0.4);
		const fits = (side: number) => {
			const tipX = point[0] + Math.cos(angle + side * 0.95) * length;
			const tipY = point[1] + Math.sin(angle + side * 0.95) * length;
			return tipX > 30 && tipX < 970 && tipY > 30 && tipY < 970;
		};
		const side = fits(preferred) || !fits(-preferred) ? preferred : -preferred;
		pieces.push(...leaf(point, angle + side * 0.95, length, a + (b - a) * reachesAt(t)));
	});

	return pieces;
}

function bloom(center: Point, scale: number, offset: number, window: Window): FlowerPiece[] {
	const [a, b] = window;
	const span = b - a;

	return [
		...ring(center, 8, 125 * scale, 40 * scale, offset, 'petal-outer', [a, a + span * 0.5], true),
		...ring(
			center,
			7,
			82 * scale,
			28 * scale,
			offset + 0.3,
			'petal-mid',
			[a + span * 0.35, a + span * 0.75],
			false
		),
		...ring(
			center,
			6,
			48 * scale,
			17 * scale,
			offset + 0.1,
			'petal-inner',
			[a + span * 0.55, a + span * 0.93],
			false
		),
		{ d: blob(center, 14 * scale, 9), kind: 'core', start: a + span * 0.82, end: a + span * 0.94 },
		{ d: spiral(center, scale), kind: 'spiral', start: a + span * 0.88, end: b }
	];
}

function sprig(curve: Cubic, t: number, offset: Point, window: Window): FlowerPiece[] {
	const [a, b] = window;
	const { point } = along(curve, t);
	const end: Point = [point[0] + offset[0], point[1] + offset[1]];
	const control: Point = [
		point[0] + offset[0] * 0.2 + jitter(12),
		point[1] + offset[1] * 0.75 + jitter(12)
	];

	return [
		{
			d: sketch([quad(point, control, end)], { wobble: 1, overshoot: 0 }),
			kind: 'twig',
			start: a,
			end: a + (b - a) * 0.3
		},
		...ring(
			end,
			5,
			125 * 0.34,
			40 * 0.34,
			jitter(1),
			'petal-outer',
			[a + (b - a) * 0.25, b],
			false
		),
		{ d: blob(end, 5, 7), kind: 'core', start: b - 0.07, end: b }
	];
}

const vineA: Cubic = [
	[1004, 1004],
	[940, 820],
	[1010, 480],
	[880, 215]
];
const vineB: Cubic = [
	[1004, 1004],
	[850, 950],
	[620, 990],
	[410, 855]
];
const vineC: Cubic = [
	[812, 842],
	[700, 860],
	[560, 830],
	[505, 625]
];

// every stroke gets its own pen pressure
const withPressure = (pieces: FlowerPiece[]): FlowerPiece[] =>
	pieces.map((piece) => ({ ...piece, weight: Number(between(0.85, 1.2).toFixed(2)) }));

export const FLOWER_STAGE_ONE: FlowerPiece[] = withPressure([
	...stem,
	...leaves,
	...bud,
	...flowerHead
]);

export const FLOWER_STAGE_TWO: FlowerPiece[] = withPressure([
	...vine(vineA, [1, 1.3], 70, [0.25, 0.38, 0.5, 0.62, 0.75]),
	...vine(vineB, [1.08, 1.38], 65, [0.28, 0.4, 0.52, 0.64, 0.76]),
	...vine(vineC, [1.16, 1.42], 55, [0.2, 0.35, 0.5, 0.65, 0.8]),
	...bloom([880, 210], 0.78, 0.4, [1.25, 1.7]),
	...bloom([410, 850], 0.85, 0.1, [1.38, 1.85]),
	...bloom([505, 610], 0.72, 0.7, [1.48, 1.95]),
	...sprig(vineA, 0.55, [-45, -75], [1.7, 1.98]),
	...sprig(vineB, 0.45, [-30, -90], [1.75, 2]),
	...sprig(vineC, 0.45, [-60, 20], [1.72, 1.98])
]);
