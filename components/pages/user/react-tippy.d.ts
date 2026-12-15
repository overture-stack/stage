import type { ReactNode } from 'react';

// react-tippy 1.4.0, its last release, omits `children` from TooltipProps although Tooltip renders them. This declares
// the prop without a runtime wrapper, and goes when react-tippy is replaced (see .dev/tech-debt.md).
declare module 'react-tippy' {
	interface TooltipProps {
		children?: ReactNode;
	}
}
