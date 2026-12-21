<script lang="ts">
	import { onMount } from 'svelte';
	import {
		FLOWER_SIZE,
		FLOWER_STAGE_ONE,
		FLOWER_STAGE_TWO,
		STAGE_ONE,
		type FlowerPiece
	} from '$lib/flower';

	const TRIGGER_SIZE = 120;
	const GROW_MS = 4200;
	const GRACE_MS = 350;
	const RETRACT_MS = 1500;

	type Bounds = { left: number; top: number; right: number; bottom: number };

	let svg: SVGSVGElement | undefined = $state();
	let progress = $state(0);
	let enabled = $state(false);

	let active = false;
	let expanded = false;
	let frameId = 0;
	let lastTime = 0;
	let reduceMotion = false;
	let leaveTimer: ReturnType<typeof setTimeout> | undefined;

	const clamp = (n: number) => Math.min(1, Math.max(0, n));
	const ease = (t: number) => 0.5 - Math.cos(Math.PI * t) / 2;
	const targetProgress = () => (expanded ? 2 : active ? 1 : 0);

	function reveal(piece: FlowerPiece) {
		return ease(clamp((progress - piece.start) / (piece.end - piece.start)));
	}

	function frame(now: number) {
		const dt = Math.max(0, Math.min(now - lastTime, 50));
		lastTime = now;
		const target = targetProgress();
		if (progress < target) {
			progress = Math.min(target, progress + dt / GROW_MS);
		} else {
			progress = Math.max(target, progress - (dt * (progress > 1 ? 2 : 1)) / RETRACT_MS);
		}
		frameId = progress === target ? 0 : requestAnimationFrame(frame);
	}

	function retarget() {
		document.documentElement.style.cursor = active ? 'pointer' : '';
		if (reduceMotion) {
			progress = targetProgress();
			return;
		}
		if (!frameId) {
			lastTime = performance.now();
			frameId = requestAnimationFrame(frame);
		}
	}

	function cancelLeave() {
		clearTimeout(leaveTimer);
		leaveTimer = undefined;
	}

	function setActive(next: boolean) {
		if (next) {
			cancelLeave();
			if (active) return;
			active = true;
			retarget();
			return;
		}
		if (!active || leaveTimer) return;
		leaveTimer = setTimeout(() => {
			leaveTimer = undefined;
			active = false;
			expanded = false;
			retarget();
		}, GRACE_MS);
	}

	function inside(bounds: Bounds, x: number, y: number) {
		return x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom;
	}

	function flowerBounds(rect: DOMRect, wide: boolean): Bounds {
		const left = wide ? 0.38 : STAGE_ONE.x / FLOWER_SIZE.width;
		const top = wide ? 0.08 : STAGE_ONE.y / FLOWER_SIZE.height;
		return {
			left: rect.left + rect.width * left,
			top: rect.top + rect.height * top,
			right: rect.right,
			bottom: rect.bottom
		};
	}

	onMount(() => {
		if (!matchMedia('(hover: hover) and (pointer: fine)').matches) return;
		const motion = matchMedia('(prefers-reduced-motion: reduce)');
		reduceMotion = motion.matches;
		enabled = true;

		function onMotionChange(event: MediaQueryListEvent) {
			reduceMotion = event.matches;
			if (!reduceMotion) return;
			cancelAnimationFrame(frameId);
			frameId = 0;
			progress = targetProgress();
		}

		function onMove(event: PointerEvent) {
			if (svg && (active || progress > 0)) {
				const bounds = flowerBounds(svg.getBoundingClientRect(), expanded || progress > 1);
				setActive(inside(bounds, event.clientX, event.clientY));
				return;
			}
			setActive(
				event.clientX >= window.innerWidth - TRIGGER_SIZE &&
					event.clientY >= window.innerHeight - TRIGGER_SIZE
			);
		}

		function onClick(event: MouseEvent) {
			if (!active || leaveTimer) return;
			if (event.target instanceof Element && event.target.closest('a, button')) return;
			expanded = !expanded;
			retarget();
		}

		const onLeave = () => setActive(false);

		motion.addEventListener('change', onMotionChange);
		window.addEventListener('pointermove', onMove, { passive: true });
		window.addEventListener('click', onClick);
		document.documentElement.addEventListener('mouseleave', onLeave);

		return () => {
			motion.removeEventListener('change', onMotionChange);
			window.removeEventListener('pointermove', onMove);
			window.removeEventListener('click', onClick);
			document.documentElement.removeEventListener('mouseleave', onLeave);
			document.documentElement.style.cursor = '';
			cancelAnimationFrame(frameId);
			cancelLeave();
		};
	});
</script>

{#snippet drawn(piece: FlowerPiece)}
	{@const t = reveal(piece)}
	<path
		class="piece {piece.kind}"
		d={piece.d}
		pathLength="1"
		style:stroke-dashoffset={1 - t}
		style:opacity={t > 0.001 ? 1 : 0}
		style:--weight={piece.weight}
		style:fill-opacity={clamp((t - 0.25) / 0.2)}
	/>
{/snippet}

{#if enabled}
	<svg
		bind:this={svg}
		class="flower"
		style:opacity={clamp(progress / 0.05)}
		viewBox="0 0 {FLOWER_SIZE.width} {FLOWER_SIZE.height}"
		aria-hidden="true"
		focusable="false"
	>
		<g transform="translate({STAGE_ONE.x} {STAGE_ONE.y})">
			{#each FLOWER_STAGE_ONE as piece (piece.d)}
				{@render drawn(piece)}
			{/each}
		</g>
		{#each FLOWER_STAGE_TWO as piece (piece.d)}
			{@render drawn(piece)}
		{/each}
	</svg>
{/if}

<style>
	.flower {
		--flower-bg: #0a0a0a;
		--flower-ink: var(--text-primary);

		position: fixed;
		right: 0;
		bottom: 0;
		z-index: -1;
		width: min(958px, 83.3vw, 100dvh);
		height: auto;
		overflow: hidden;
		pointer-events: none;
		fill: none;
		stroke: var(--flower-ink);
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	:global(:root.light) .flower {
		--flower-bg: #fafafa;
	}

	.piece {
		stroke-dasharray: 1 1;
		stroke-width: calc(var(--sw, 1.6) * var(--weight, 1) * 1px);
	}

	.stem {
		--sw: 2.4;
	}

	.twig {
		--sw: 1.7;
	}

	.vein {
		--sw: 1;
	}

	.hatch {
		--sw: 0.8;
	}

	.leaf,
	.bud,
	.petal-outer,
	.petal-mid,
	.petal-inner {
		fill: var(--flower-bg);
	}

	.core {
		fill: var(--flower-ink);
	}

	.spiral {
		stroke: var(--flower-bg);
		--sw: 1.2;
	}

	@media (hover: none), (pointer: coarse) {
		.flower {
			display: none;
		}
	}
</style>
