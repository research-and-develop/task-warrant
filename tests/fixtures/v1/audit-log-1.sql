-- A log of version 1, written on 2026-12-29 by the last commit that wrote it (4b13a9e) and printed as SQL.
CREATE TABLE jobs (
    seq INTEGER PRIMARY KEY, day INTEGER NOT NULL, job TEXT NOT NULL UNIQUE, plan TEXT NOT NULL,
    client TEXT NOT NULL, environment TEXT NOT NULL, operation TEXT NOT NULL, target TEXT NOT NULL, warrant TEXT NOT NULL,
    started INTEGER NOT NULL, ended INTEGER, status TEXT, problem TEXT, returned INTEGER
  ) STRICT;
CREATE INDEX jobs_plan ON jobs (plan);
CREATE INDEX jobs_client ON jobs (client, seq);
CREATE INDEX jobs_unconfirmed ON jobs (seq) WHERE returned IS NULL;
CREATE TABLE refusals (
    client TEXT NOT NULL, hour INTEGER NOT NULL, call TEXT NOT NULL, reason TEXT NOT NULL, operation TEXT NOT NULL, target TEXT NOT NULL,
    seq INTEGER NOT NULL, day INTEGER NOT NULL, count INTEGER NOT NULL, first INTEGER NOT NULL, last INTEGER NOT NULL,
    PRIMARY KEY (client, hour, call, reason, operation, target)
  ) STRICT;
CREATE UNIQUE INDEX refusals_seq ON refusals (seq);
CREATE INDEX refusals_day ON refusals (day);
CREATE TABLE events (
    seq INTEGER PRIMARY KEY, day INTEGER NOT NULL, at INTEGER NOT NULL, event TEXT NOT NULL, detail TEXT NOT NULL,
    lost_hour INTEGER UNIQUE
  ) STRICT;
CREATE INDEX events_day ON events (day);
CREATE TABLE days (day INTEGER PRIMARY KEY, date INTEGER NOT NULL) STRICT;
INSERT INTO jobs (seq, day, job, plan, client, environment, operation, target, warrant, started, ended, status, problem, returned) VALUES (3, 1, 'j-1', 'p-1', 'a', 'demo', 'host.disk_usage', 'web-01', 'demo-a', 1796119200001, 1796119200002, 'succeeded', NULL, 1796119200002);
INSERT INTO refusals (client, hour, call, reason, operation, target, seq, day, count, first, last) VALUES ('a', 498922, 'plan', 'target-not-covered', 'host.disk_usage', 'db-99', 5, 1, 1, 1796119200003, 1796119200003);
INSERT INTO events (seq, day, at, event, detail, lost_hour) VALUES (1, 1, 1796115600000, 'service-started', '{}', NULL);
INSERT INTO events (seq, day, at, event, detail, lost_hour) VALUES (2, 1, 1796119200000, 'session-opened', '{"end":"never","warrants":["demo-a"]}', NULL);
INSERT INTO events (seq, day, at, event, detail, lost_hour) VALUES (6, 1, 1796119200004, 'session-closed', '{"why":"locked"}', NULL);
INSERT INTO events (seq, day, at, event, detail, lost_hour) VALUES (7, 1, 1796119200005, 'service-stopped', '{}', NULL);
INSERT INTO days (day, date) VALUES (1, 20788);
PRAGMA application_id = 1415004492;
PRAGMA user_version = 1;
