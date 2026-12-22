package deploy

import "testing"

// CI asks for the latest release only: an older one it asks for (a run of before, its failed jobs run again on GitHub
// with the version it planned then; the deploy key in other hands) never takes the place of a newer one that is live.
// By hand it does, and CI still brings the newer one back.
func TestNotOlderFromCI(t *testing.T) {
	t.Parallel()
	for _, c := range []struct{ live, asked string }{{"v1.0.2", "v1.0.1"}, {"v1.0.10", "v1.0.9"}, {"v1.1.0", "v1.0.9"}, {"v2.0.0", "v1.10.0"}} {
		t.Run(c.asked+" over "+c.live, func(t *testing.T) {
			t.Parallel()
			m := newMachine(t)
			m.install(release{tag: c.live, migrations: healthy.migrations})
			m.publish(release{tag: c.asked, migrations: healthy.migrations})
			out, code := m.deploy(c.asked, "ci")
			if m.live() != c.live || m.restarted() {
				t.Fatalf("CI put %s in place of %s (exit %d):\n%s", c.asked, m.live(), code, out)
			}
			expect(t, out, code, 1, "older than "+c.live)

			out, code = m.deploy(c.asked)
			expect(t, out, code, 0, "live: "+c.asked)
			m.publish(release{tag: c.live, migrations: healthy.migrations})
			out, code = m.deploy(c.live, "ci")
			expect(t, out, code, 0, "live: "+c.live)
		})
	}
}
