// The demo's protected tasks, on mock data only. "wishlist-summary" is the one in-scope task an
// agent asks for; "export-contacts" is the unrelated call its pass must not open.

import type { Task } from "./workflow.ts";

const WISHLIST = [
	{ item: "Wool socks", priority: "high", price: 12 },
	{ item: "A board game for four", priority: "medium", price: 35 },
	{ item: "Hot chocolate kit", priority: "low", price: 9 },
];

export const demoTasks: Record<string, Task> = {
	"wishlist-summary": (claims) => ({
		forAgent: claims.sub,
		items: WISHLIST.length,
		total: WISHLIST.reduce((sum, w) => sum + w.price, 0),
		topPriority: WISHLIST.filter((w) => w.priority === "high").map((w) => w.item),
	}),
	"export-contacts": () => ({
		contacts: [{ name: "Example Elf", email: "elf@workshop.example" }],
	}),
};
