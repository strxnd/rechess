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
