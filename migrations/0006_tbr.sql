-- TBR (to be read): books she wants to buy and read. They live on the
-- existing wish list (list_code 'wish'), which the app now calls TBR, and
-- stay out of the library, the bookcases and the stats until she buys them.
--   buy_url   one store page of her own for the book (https only)
--   priority  1 high, 2 medium, 3 low, or empty
-- Nothing is renamed or removed except the list's label.
ALTER TABLE shelf_items ADD COLUMN buy_url TEXT;
ALTER TABLE shelf_items ADD COLUMN priority INTEGER;
UPDATE lists SET label = 'TBR' WHERE code = 'wish';
