-- Collections: a series or set she's collecting, as the complete list of its
-- books in order. The app matches the list against her library to show which
-- ones she has. Only adds: nothing is renamed or removed.
CREATE TABLE book_sets (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  author      TEXT,
  titles_json TEXT NOT NULL DEFAULT '[]',
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  created_by  TEXT,
  updated_by  TEXT,
  deleted_at  TEXT
);

-- The Oz shelf she already has, as her first Collection.
INSERT INTO book_sets (id, name, author, titles_json) VALUES (
  'set-baum-oz', 'Oz', 'L. Frank Baum',
  '["The Wonderful Wizard of Oz","The Marvelous Land of Oz","Ozma of Oz","Dorothy and the Wizard in Oz","The Road to Oz","The Emerald City of Oz","The Patchwork Girl of Oz","Tik-Tok of Oz","The Scarecrow of Oz","Rinkitink in Oz","The Lost Princess of Oz","The Tin Woodman of Oz","The Magic of Oz","Glinda of Oz"]'
);
