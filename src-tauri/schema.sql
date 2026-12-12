CREATE TABLE library (
  id TEXT PRIMARY KEY NOT NULL,
  added INTEGER NOT NULL,
  summary TEXT NOT NULL,
  game TEXT NOT NULL,
  study TEXT NOT NULL DEFAULT '{}',
  review TEXT
);
CREATE INDEX recent ON library(added DESC);
CREATE TABLE preferences (key TEXT PRIMARY KEY NOT NULL, data TEXT NOT NULL);
CREATE TABLE cache (key TEXT PRIMARY KEY NOT NULL, data TEXT NOT NULL, touched INTEGER NOT NULL);
CREATE INDEX last_access ON cache(touched);
CREATE TABLE archives (key TEXT PRIMARY KEY NOT NULL, etag TEXT, body TEXT NOT NULL);
CREATE TABLE training (id TEXT PRIMARY KEY NOT NULL, game_id TEXT NOT NULL, ply INTEGER NOT NULL, data TEXT NOT NULL);
CREATE INDEX training_game ON training(game_id);
CREATE TRIGGER remove_training AFTER DELETE ON library
BEGIN
  DELETE FROM training WHERE game_id = OLD.id;
END;

-- A single statement keeps replacement of reviews and training history atomic,
-- even when the SQL plugin sends successive commands to different connections.
CREATE VIEW restore_batch (games, puzzles) AS SELECT '', '' WHERE 0;
CREATE TRIGGER restore_data INSTEAD OF INSERT ON restore_batch
BEGIN
  DELETE FROM training WHERE game_id IN (SELECT value->>'id' FROM json_each(NEW.games));
  INSERT OR REPLACE INTO library (id, added, summary, game, study, review)
    SELECT value->>'id', value->>'added', value->>'summary', value->>'game', value->>'study', value->>'review'
    FROM json_each(NEW.games);
  INSERT INTO training (id,game_id,ply,data)
    SELECT value->>'id', value->>'gameId', value->>'ply', value
    FROM json_each(NEW.puzzles);
END;
