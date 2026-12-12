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
