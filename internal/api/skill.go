package api

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/labstack/echo/v5"

	"github.com/o-ga09/interview-gemini-live/internal/skill"
	"github.com/o-ga09/interview-gemini-live/internal/store"
)

const (
	kindStandard = "standard"
	kindCustom   = "custom"
)

type SkillResponse struct {
	ID        string    `json:"id"`
	Slug      string    `json:"slug"`
	Version   int       `json:"version"`
	Kind      string    `json:"kind"`
	Name      string    `json:"name"`
	Body      string    `json:"body"`
	CreatedAt time.Time `json:"createdAt"`
}

func toSkillResponse(k store.Skill) SkillResponse {
	return SkillResponse{ID: k.ID, Slug: k.Slug, Version: k.Version, Kind: k.Kind, Name: k.Name, Body: k.Body, CreatedAt: k.CreatedAt.UTC()}
}

const msgSkillNotFound = "指定されたスキルが見つかりません。"

func (s *Server) ListSkills(c *echo.Context) error {
	var q ListSkillsQuery
	if err := bind(c, &q); err != nil {
		return err
	}
	kind := q.Kind
	skills, err := s.store.ListLatestSkills(c.Request().Context())
	if err != nil {
		return err
	}
	items := make([]SkillResponse, 0, len(skills))
	for _, k := range skills {
		if kind == "" || k.Kind == kind {
			items = append(items, toSkillResponse(k))
		}
	}
	return c.JSON(http.StatusOK, map[string]any{"items": items})
}

func (s *Server) CreateSkill(c *echo.Context) error {
	var in CreateSkillRequest
	if err := bindBody(c, &in); err != nil {
		return err
	}
	if err := validateSkillBody(in.Body); err != nil {
		return err
	}
	ctx := c.Request().Context()
	// 既存 slug への作成は新バージョンの追加(更新)になってしまうため、先に重複を弾く。
	_, err := s.store.GetLatestSkill(ctx, in.Slug)
	if err == nil {
		return errConflict("この slug はすでに使われています。")
	}
	if !errors.Is(err, store.ErrNotFound) {
		return err
	}
	k, err := s.store.CreateSkillVersion(ctx, in.Slug, kindCustom, in.Name, in.Body)
	if err != nil {
		return fromStore(err, msgSkillNotFound, "この slug はすでに使われています。")
	}
	return c.JSON(http.StatusCreated, toSkillResponse(k))
}

func (s *Server) GetSkill(c *echo.Context) error {
	k, err := s.skillByID(c)
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, toSkillResponse(k))
}

func (s *Server) UpdateSkill(c *echo.Context) error {
	k, err := s.skillByID(c)
	if err != nil {
		return err
	}
	if k.Kind == kindStandard {
		return errForbidden("標準スキルは変更できません。")
	}
	var in UpdateSkillRequest
	if err := bindBody(c, &in); err != nil {
		return err
	}
	if err := validateSkillBody(in.Body); err != nil {
		return err
	}
	next, err := s.store.CreateSkillVersion(c.Request().Context(), k.Slug, k.Kind, in.Name, in.Body)
	if err != nil {
		return fromStore(err, msgSkillNotFound, "同時に更新されました。もう一度お試しください。")
	}
	return c.JSON(http.StatusOK, toSkillResponse(next))
}

// DeleteSkill は自作スキルを slug ごと(全バージョン)削除する。セッションから参照されていれば 409。
func (s *Server) DeleteSkill(c *echo.Context) error {
	k, err := s.skillByID(c)
	if err != nil {
		return err
	}
	if k.Kind == kindStandard {
		return errForbidden("標準スキルは削除できません。")
	}
	if err := s.store.DeleteSkillSlug(c.Request().Context(), k.Slug); err != nil {
		return fromStore(err, msgSkillNotFound, "セッションから参照されているため削除できません。")
	}
	return c.NoContent(http.StatusNoContent)
}

// skillByID はパスの id からスキルを引く。UUID でなければ存在しない扱い。
func (s *Server) skillByID(c *echo.Context) (store.Skill, error) {
	id := pathID(c)
	if !isUUID(id) {
		return store.Skill{}, errNotFound(msgSkillNotFound)
	}
	k, err := s.store.GetSkill(c.Request().Context(), id)
	if err != nil {
		return store.Skill{}, fromStore(err, msgSkillNotFound, "")
	}
	return k, nil
}

// SyncStandardSkills は同梱の標準スキル(internal/skill/standard)を DB に反映する。
// 標準スキルと同じ slug の自作スキルがある場合はその slug をスキップする(自作を壊さない)。
func (s *Server) SyncStandardSkills(ctx context.Context) error {
	for _, st := range skill.StandardSkills() {
		added, err := s.store.EnsureStandardSkill(ctx, st.Slug, st.Name, st.Body())
		switch {
		case errors.Is(err, store.ErrConflict):
			s.log.Warn("standard skill slug is used by a custom skill; skipped", "slug", st.Slug)
		case err != nil:
			return err
		case added:
			s.log.Info("standard skill synced", "slug", st.Slug)
		}
	}
	return nil
}

// validateSkillBody は作成・更新時に本文がスキル定義(ADR-0014)として正しいか検証する。
func validateSkillBody(body string) error {
	if _, err := skill.Parse(body); err != nil {
		if skill.IsValidation(err) {
			return errBadRequest("body: " + err.Error())
		}
		return err
	}
	return nil
}
