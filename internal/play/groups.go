package play

// Groups are friends by a link sent to a chat (the owner, 2026-12-09, the v7 redesign): a player names one („Семейство“),
// gets its link and sends it where their people talk; whoever opens it and joins becomes a friend of everyone in it, at
// once, as a yes to a request would make them (befriend). The group's page ranks its members by their right answers in
// the month's issues, from nothing each month, and Приятели says who leads it. A group is nothing else: no chat, no
// news, no board of its own beyond the month; a member leaves it and keeps their friends.
//
// What one player can do to others is bounded: a group holds MaxMembers, a player is in MaxGroups, and its name passes
// a player's name checks (account.GroupName). Only its members and whoever has its link see it. A friendship a group
// made tells nobody of a yes (no one asked), and a member who leaves and joins again befriends nobody anew: a friend
// removed doesn't come back by a group (there is no blocking: DECISIONS.md).

import (
	"context"
	"database/sql"
	"errors"
	"fmt"

	"github.com/almanac-bg/almanac/internal/account"
	"github.com/almanac-bg/almanac/internal/store"
)

const (
	// MaxMembers is how many players a group holds: a family's chat, a class's, an office's.
	MaxMembers = 50
	// MaxGroups is how many groups a player is in.
	MaxGroups = 20
)

var (
	ErrNoGroup     = errors.New("no such group")
	ErrGroupFull   = errors.New("the group is full")
	ErrManyGroups  = errors.New("in too many groups")
	ErrGroupName   = errors.New("a group's name it can't have")
	ErrNotInGroup  = errors.New("not in the group")
	ErrInGroupOnce = errors.New("in the group already")
)

// groupName is a group's name as it's kept (account.GroupName), or ErrGroupName.
func groupName(s string) (string, error) {
	s, err := account.GroupName(s)
	if err != nil {
		return "", ErrGroupName
	}
	return s, nil
}

// MakeGroup makes a group of a name, with its maker in it, and gives its code (its link: /groups/<code>).
func (g *Game) MakeGroup(ctx context.Context, userID int64, name string) (string, error) {
	name, err := groupName(name)
	if err != nil {
		return "", err
	}
	code := newCode()
	err = g.DB.Tx(ctx, func(tx *sql.Tx) error {
		if err := groupsRoom(tx, userID); err != nil {
			return err
		}
		now := store.Ms(g.Now())
		res, err := tx.Exec(`INSERT INTO chat_groups (code, name, user_id, created) VALUES (?, ?, ?, ?)`,
			code, name, userID, now)
		if err != nil {
			return err
		}
		id, err := res.LastInsertId()
		if err != nil {
			return err
		}
		_, err = tx.Exec(`INSERT INTO chat_group_members (group_id, user_id, joined) VALUES (?, ?, ?)`, id, userID, now)
		return err
	})
	return code, err
}

// groupsRoom is ErrManyGroups if a player is in MaxGroups already.
func groupsRoom(tx *sql.Tx, userID int64) error {
	var n int
	if err := tx.QueryRow(`SELECT count(*) FROM chat_group_members WHERE user_id = ? AND left_at IS NULL`, userID).
		Scan(&n); err != nil {
		return err
	}
	if n >= MaxGroups {
		return ErrManyGroups
	}
	return nil
}

// JoinGroup puts a player in the group of a code and, the first time, makes them a friend of each in it, all in one
// write: no one told of a yes (no one asked: groupFriends), and a member with MaxFriends already stays in the group
// without them. One who left and joins again comes back to the group alone. It gives the group's name.
func (g *Game) JoinGroup(ctx context.Context, userID int64, code string) (string, error) {
	var name string
	err := g.DB.Tx(ctx, func(tx *sql.Tx) error {
		var id int64
		err := tx.QueryRow(`SELECT id, name FROM chat_groups WHERE code = ?`, code).Scan(&id, &name)
		if errors.Is(err, sql.ErrNoRows) {
			return ErrNoGroup
		}
		if err != nil {
			return err
		}
		var was sql.NullInt64 // their row: in it (NULL), or when they left
		var had bool
		err = tx.QueryRow(`SELECT left_at FROM chat_group_members WHERE group_id = ? AND user_id = ?`, id, userID).Scan(&was)
		switch {
		case errors.Is(err, sql.ErrNoRows):
		case err != nil:
			return err
		case !was.Valid:
			return ErrInGroupOnce
		default:
			had = true
		}
		var n int
		if err := tx.QueryRow(`SELECT count(*) FROM chat_group_members WHERE group_id = ? AND left_at IS NULL`, id).
			Scan(&n); err != nil {
			return err
		}
		if n >= MaxMembers {
			return ErrGroupFull
		}
		if err := groupsRoom(tx, userID); err != nil {
			return err
		}
		now := store.Ms(g.Now())
		if had {
			_, err := tx.Exec(`UPDATE chat_group_members SET left_at = NULL, joined = ? WHERE group_id = ? AND user_id = ?`,
				now, id, userID)
			return err
		}
		if err := g.groupFriends(tx, id, userID); err != nil {
			return err
		}
		_, err = tx.Exec(`INSERT INTO chat_group_members (group_id, user_id, joined) VALUES (?, ?, ?)`, id, userID, now)
		return err
	})
	return name, err
}

// groupFriends makes a player joining a group a friend of each in it (befriend), none of them told of a yes: neither
// asked (asked = 0 both ways). A member with MaxFriends already is passed over.
func (g *Game) groupFriends(tx *sql.Tx, groupID, userID int64) error {
	rows, err := tx.Query(`SELECT user_id FROM chat_group_members WHERE group_id = ? AND left_at IS NULL`, groupID)
	if err != nil {
		return err
	}
	var members []int64
	for rows.Next() {
		var m int64
		if err := rows.Scan(&m); err != nil {
			rows.Close()
			return err
		}
		members = append(members, m)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for _, m := range members {
		var already bool
		if err := tx.QueryRow(`SELECT EXISTS (SELECT 1 FROM friends WHERE user_id = ? AND friend_id = ?)`, m, userID).
			Scan(&already); err != nil {
			return err
		}
		if already {
			continue
		}
		if err := g.befriend(tx, m, userID); errors.Is(err, ErrManyFriends) {
			continue
		} else if err != nil {
			return err
		}
		if _, err := tx.Exec(`UPDATE friends SET asked = 0 WHERE user_id = ? AND friend_id = ?`, m, userID); err != nil {
			return err
		}
	}
	return nil
}

// LeaveGroup takes a player out of a group; their friends stay, and their row, with when they left (JoinGroup). The
// last one out, the group goes.
func (g *Game) LeaveGroup(ctx context.Context, userID int64, code string) error {
	return g.DB.Tx(ctx, func(tx *sql.Tx) error {
		res, err := tx.Exec(`UPDATE chat_group_members SET left_at = ? WHERE user_id = ? AND left_at IS NULL
			AND group_id = (SELECT id FROM chat_groups WHERE code = ?)`, store.Ms(g.Now()), userID, code)
		if err != nil {
			return err
		}
		if n, err := res.RowsAffected(); err != nil || n == 0 {
			if err == nil {
				err = ErrNotInGroup
			}
			return err
		}
		_, err = tx.Exec(`DELETE FROM chat_groups WHERE code = ? AND NOT EXISTS (SELECT 1 FROM chat_group_members
			WHERE group_id = chat_groups.id AND left_at IS NULL)`, code)
		return err
	})
}

// Member is a player in a group, with their right answers in the month's issues (Rights), the days they played it,
// and their place by the right answers (Place: shared by equals, 1, 2, 2, 4; none before a right answer).
type Member struct {
	ID     int64  `json:"id"`
	Name   string `json:"name"`
	Rights int    `json:"rights"`
	Days   int    `json:"days"`
	Place  int    `json:"place,omitempty"`
	Look
}

// Group is a group as a player sees it: its name, its link's code, its members (best in the month first) or, on
// Приятели's list, how many they are and who leads the month (Leaders: all with its most right answers, none if nobody
// played yet); and whether the player is in it (one who isn't sees it by its link, to join).
type Group struct {
	Code    string   `json:"code"`
	Name    string   `json:"name"`
	Count   int      `json:"count"`
	In      bool     `json:"in"`
	Members []Member `json:"members,omitempty"`
	Leaders []Member `json:"leaders,omitempty"`
}

// MonthOf is the month a day is in, as its first day and the day itself (time.DateOnly): the month's issues so far.
func MonthOf(day string) (from, to string) { return day[:len("2006-01")] + "-01", day }

// membersSQL is the members of groups (?4: a SQL list), each with their right answers and days in the month's issues
// (?2 to ?3), each run as the viewer (?1) sees it (fairFor: a script's game is only its player's), best first.
const membersSQL = `SELECT m.group_id, u.id, u.name, ` + "%s" + `, coalesce(sum(r.rights), 0), count(r.id)
	FROM chat_group_members m JOIN users u ON u.id = m.user_id
	LEFT JOIN runs r ON r.user_id = m.user_id AND r.kind = 'day' AND r.day BETWEEN ?2 AND ?3
		AND r.finished_at IS NOT NULL AND (NOT r.shadow AND NOT r.pencil OR r.user_id = ?1)
	WHERE m.group_id IN (%s) AND m.left_at IS NULL
	GROUP BY m.group_id, m.user_id
	ORDER BY 5 DESC, u.name`

// members is the members of groups (in, a SQL list of ids, its own arguments after the viewer and the month's days),
// by group.
func (g *Game) members(ctx context.Context, viewer int64, in string, args ...any) (map[int64][]Member, error) {
	from, to := MonthOf(g.Today())
	rows, err := g.DB.Read.QueryContext(ctx, fmt.Sprintf(membersSQL, faceColumn, in),
		append([]any{viewer, from, to}, args...)...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[int64][]Member{}
	for rows.Next() {
		var id int64
		var m Member
		if err := rows.Scan(&id, &m.ID, &m.Name, &m.Face, &m.Rights, &m.Days); err != nil {
			return nil, err
		}
		out[id] = append(out[id], m)
	}
	for _, ms := range out {
		for i := range ms {
			switch {
			case ms[i].Rights == 0:
			case i > 0 && ms[i].Rights == ms[i-1].Rights:
				ms[i].Place = ms[i-1].Place
			default:
				ms[i].Place = i + 1
			}
		}
	}
	return out, rows.Err()
}

// GroupsOf is the groups a player is in, the latest joined first, each with how many are in it and who leads the
// month.
func (g *Game) GroupsOf(ctx context.Context, userID int64) ([]Group, error) {
	rows, err := g.DB.Read.QueryContext(ctx, `SELECT c.id, c.code, c.name FROM chat_group_members m
		JOIN chat_groups c ON c.id = m.group_id WHERE m.user_id = ? AND m.left_at IS NULL ORDER BY m.joined DESC, c.id DESC`, userID)
	if err != nil {
		return nil, err
	}
	var list []Group
	var ids []int64
	for rows.Next() {
		var id int64
		var gr Group
		if err := rows.Scan(&id, &gr.Code, &gr.Name); err != nil {
			rows.Close()
			return nil, err
		}
		gr.In = true
		list = append(list, gr)
		ids = append(ids, id)
	}
	rows.Close()
	if err := rows.Err(); err != nil || len(list) == 0 {
		return list, err
	}
	members, err := g.members(ctx, userID, `SELECT group_id FROM chat_group_members WHERE user_id = ?4 AND left_at IS NULL`, userID)
	if err != nil {
		return nil, err
	}
	for i, id := range ids {
		ms := members[id]
		list[i].Count = len(ms)
		list[i].Leaders = leaders(ms)
	}
	return list, nil
}

// leaders is the members (best first) with the month's most right answers; none before anyone has one.
func leaders(ms []Member) []Member {
	var out []Member
	for _, m := range ms {
		if m.Rights == 0 || m.Rights < ms[0].Rights {
			break
		}
		out = append(out, m)
	}
	return out
}

// GroupByCode is the group of a code as a player sees it: in it, with its members, best in the month first; not in
// it (come by its link), with its name, how many are in it and who leads, to join. ErrNoGroup if there's none.
func (g *Game) GroupByCode(ctx context.Context, userID int64, code string) (Group, error) {
	var gr Group
	var id int64
	err := g.DB.Read.QueryRowContext(ctx, `SELECT c.id, c.code, c.name,
		EXISTS (SELECT 1 FROM chat_group_members WHERE group_id = c.id AND user_id = ?2 AND left_at IS NULL)
		FROM chat_groups c WHERE c.code = ?1`, code, userID).Scan(&id, &gr.Code, &gr.Name, &gr.In)
	if errors.Is(err, sql.ErrNoRows) {
		return gr, ErrNoGroup
	}
	if err != nil {
		return gr, err
	}
	members, err := g.members(ctx, userID, `?4`, id)
	if err != nil {
		return gr, err
	}
	ms := members[id]
	gr.Count = len(ms)
	gr.Leaders = leaders(ms)
	if gr.In {
		gr.Members = ms
	}
	return gr, nil
}

// Tally is a player's month against a friend: the days of its issues both played, won and lost by the day's verdict
// (more right, then the number nearer: resultOrder), from nothing each month. A day equal both ways counts for neither.
type Tally struct {
	Won  int `json:"won"`
	Lost int `json:"lost"`
}

// TalliesOf is a player's month against each friend who played a day of it with them (by the friend's id). Their own
// games count as they see them (fairFor), a friend's as others do (othersSee).
func (g *Game) TalliesOf(ctx context.Context, userID int64) (map[int64]Tally, error) {
	return g.talliesTo(ctx, userID, g.Today())
}

// talliesTo is TalliesOf over the month of a day, up to it.
func (g *Game) talliesTo(ctx context.Context, userID int64, day string) (map[int64]Tally, error) {
	from, to := MonthOf(day)
	rows, err := g.DB.Read.QueryContext(ctx, `SELECT them.user_id,
			sum(me.rights > them.rights OR me.rights = them.rights AND me.closeness > them.closeness),
			sum(me.rights < them.rights OR me.rights = them.rights AND me.closeness < them.closeness)
		FROM runs me CROSS JOIN friends f ON f.user_id = me.user_id
		CROSS JOIN runs them ON them.user_id = f.friend_id AND them.kind = 'day' AND them.day = me.day
			AND them.finished_at IS NOT NULL AND `+othersSee("them")+`
		WHERE me.user_id = ?1 AND me.kind = 'day' AND me.day BETWEEN ?2 AND ?3 AND me.finished_at IS NOT NULL
		GROUP BY them.user_id`, userID, from, to)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[int64]Tally{}
	for rows.Next() {
		var id int64
		var t Tally
		if err := rows.Scan(&id, &t.Won, &t.Lost); err != nil {
			return nil, err
		}
		out[id] = t
	}
	return out, rows.Err()
}
