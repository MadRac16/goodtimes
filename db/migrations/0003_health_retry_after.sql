-- T6: remember Retry-After from 429 answers.
ALTER TABLE source_health ADD COLUMN retry_after TEXT;
