import { moment } from "obsidian";

declare global {
	interface Window {
		/** Obsidian 内置的 Moment.js，桌面端与移动端均可用。 */
		moment: typeof moment;
	}
}
