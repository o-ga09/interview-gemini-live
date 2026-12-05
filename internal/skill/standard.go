package skill

import (
	"embed"
	"encoding/json"
	"fmt"
	"io/fs"
	"sort"
)

//go:embed standard/*.json
var standardFS embed.FS

// Standard は同梱の標準スキル(読み取り専用)。
// バージョンは DB への同期時に付与する(内容が変わったら新バージョンを追加する)。
type Standard struct {
	Slug string
	Name string
	Def  Definition
}

// Body は DB に保存する本文(正規化した JSON)。
func (s Standard) Body() string { return s.Def.Marshal() }

type standardFile struct {
	Name       string          `json:"name"`
	Definition json.RawMessage `json:"definition"`
}

// StandardSkills は同梱の標準スキルを slug 順で返す。ファイル名(拡張子なし)が slug。
// 同梱ファイルが不正ならプログラムエラーなので panic する(テストで検知する)。
func StandardSkills() []Standard {
	entries, err := fs.ReadDir(standardFS, "standard")
	if err != nil {
		panic(err)
	}
	var out []Standard
	for _, e := range entries {
		slug := e.Name()[:len(e.Name())-len(".json")]
		data, err := standardFS.ReadFile("standard/" + e.Name())
		if err != nil {
			panic(err)
		}
		var f standardFile
		if err := json.Unmarshal(data, &f); err != nil {
			panic(fmt.Sprintf("standard skill %s: %v", slug, err))
		}
		def, err := Parse(string(f.Definition))
		if err != nil {
			panic(fmt.Sprintf("standard skill %s: %v", slug, err))
		}
		out = append(out, Standard{Slug: slug, Name: f.Name, Def: def})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Slug < out[j].Slug })
	return out
}
