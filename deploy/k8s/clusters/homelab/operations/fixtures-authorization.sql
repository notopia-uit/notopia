-- Homelab fixture workspace 110 memberships.
-- Local development fixtures use Authentik user IDs 110-112, which do not
-- exist on the homelab Authentik. Use the real homelab users instead.
INSERT INTO casbin_rule (ptype, v0, v1, v2, v3, v4, v5)
VALUES
  ('g', 'user:26', 'owner', 'workspace:00000000-0000-4000-8000-000000000110', '', '', ''),
  ('g', 'user:7', 'viewer', 'workspace:00000000-0000-4000-8000-000000000110', '', '', '')
ON CONFLICT DO NOTHING;
