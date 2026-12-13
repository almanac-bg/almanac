// How a player stands, as Профил shows them their own: their avatar and each chapter's ink. No lifetime totals, and no list of past games: a game isn't gone over after its day (play/stats.go).

import { api } from "../lib/api.ts";

export interface Stats {
  /** The player's avatar, as others see it (a shape). */
  avatar: string;
  /** Each chapter's ink, as the book has it (its Алманах card's number): Профил's seals say it. */
  ink?: Record<string, number>;
}

export const loadStats = () => api<Stats>("GET", "/api/me/stats");
