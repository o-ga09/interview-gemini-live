package api

import (
	"errors"
	"fmt"
	"net/http"

	"github.com/labstack/echo/v5"

	"github.com/o-ga09/interview-gemini-live/internal/store"
)

// スキルのエクスポート/インポート(F-13)。バックアップ・移行用で、他者への共有は対象外。
// 対象は自作スキルの最新バージョンだけ(標準スキルはアプリに同梱されているため含めない)。
const (
	skillExportFormat  = "interview-skills"
	skillExportVersion = 1
)

type SkillExportResponse struct {
	Format     string              `json:"format"`
	Version    int                 `json:"version"`
	ExportedAt string              `json:"exportedAt"`
	Skills     []SkillTransferItem `json:"skills"`
}

// ExportSkills は自作スキルをファイル用の JSON で返す。
func (s *Server) ExportSkills(c *echo.Context) error {
	all, err := s.store.ListLatestSkills(c.Request().Context())
	if err != nil {
		return err
	}
	items := make([]SkillTransferItem, 0, len(all))
	for _, k := range all {
		if k.Kind == kindCustom {
			items = append(items, SkillTransferItem{Slug: k.Slug, Name: k.Name, Body: k.Body})
		}
	}
	return c.JSON(http.StatusOK, SkillExportResponse{
		Format: skillExportFormat, Version: skillExportVersion, ExportedAt: s.now().Format("2006-01-02T15:04:05Z07:00"), Skills: items,
	})
}

type ImportSkillsResponse struct {
	// Created は新しく作ったスキル、Updated は同じ slug の自作スキルに新バージョンを足したもの、
	// Unchanged は内容が同じで何もしなかったもの。Skipped は標準スキルと同じ slug のため取り込まなかったもの。
	Created   int      `json:"created"`
	Updated   int      `json:"updated"`
	Unchanged int      `json:"unchanged"`
	Skipped   []string `json:"skipped"`
}

// ImportSkills はエクスポートしたファイルから自作スキルを取り込む。
// 全件を検証してから反映する(1 件でも不正なら何も取り込まない)。同じ slug の自作スキルは新バージョンになる。
func (s *Server) ImportSkills(c *echo.Context) error {
	var in ImportSkillsRequest
	if err := bindBody(c, &in); err != nil {
		return err
	}
	seen := map[string]bool{}
	for i, it := range in.Skills {
		if err := validateSkillBody(it.Body); err != nil {
			var ae *apiError
			if errors.As(err, &ae) {
				return errBadRequest(fmt.Sprintf("skills[%d] (%s): %s", i, it.Slug, ae.message))
			}
			return err
		}
		if seen[it.Slug] {
			return errBadRequest(fmt.Sprintf("skills[%d]: slug %q が重複しています。", i, it.Slug))
		}
		seen[it.Slug] = true
	}

	ctx := c.Request().Context()
	res := ImportSkillsResponse{Skipped: []string{}}
	for _, it := range in.Skills {
		cur, err := s.store.GetLatestSkill(ctx, it.Slug)
		switch {
		case err == nil && cur.Kind == kindStandard:
			res.Skipped = append(res.Skipped, it.Slug)
			continue
		case err == nil && cur.Name == it.Name && cur.Body == it.Body:
			res.Unchanged++
			continue
		case err == nil:
			res.Updated++
		case errors.Is(err, store.ErrNotFound):
			res.Created++
		default:
			return err
		}
		if _, err := s.store.CreateSkillVersion(ctx, it.Slug, kindCustom, it.Name, it.Body); err != nil {
			return fromStore(err, msgSkillNotFound, "同時に更新されました。もう一度お試しください。")
		}
	}
	return c.JSON(http.StatusOK, res)
}
