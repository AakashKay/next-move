import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const journal = sqliteTable("journal", {
  owner: text().notNull(),
  kind: text().notNull(),
  id: text().notNull(),
  data: text().notNull(),
}, table => [primaryKey({ columns: [table.owner, table.kind, table.id] })]);

export const importedGames = sqliteTable("imported_games", {
  handle: text().notNull(),
  id: text().notNull(),
  played: integer().notNull(),
  data: text().notNull(),
}, table => [
  primaryKey({ columns: [table.handle, table.id] }),
  index("games_by_date").on(table.handle, table.played),
]);

export const syncHistory = sqliteTable("sync_history", {
  handle: text().primaryKey(),
  synced: integer().notNull(),
});
