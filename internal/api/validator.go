package api

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"reflect"
	"regexp"
	"strings"

	"github.com/go-playground/validator/v10"
	"github.com/labstack/echo/v5"
)

var (
	reYearMonth = regexp.MustCompile(`^\d{4}-(0[1-9]|1[0-2])$`)
	reSlug      = regexp.MustCompile(`^[a-z0-9]+(-[a-z0-9]+)*$`)
)

// requestValidator は echo.Validator の実装(go-playground/validator)。
// 検証エラーは 400 の apiError に変換して返す。
type requestValidator struct{ v *validator.Validate }

func newRequestValidator() *requestValidator {
	v := validator.New(validator.WithRequiredStructEnabled())
	// エラーメッセージのフィールド名は JSON / クエリ上の名前にする。
	v.RegisterTagNameFunc(func(f reflect.StructField) string {
		for _, key := range []string{"json", "query"} {
			if name, _, _ := strings.Cut(f.Tag.Get(key), ","); name != "" && name != "-" {
				return name
			}
		}
		return f.Name
	})
	// 登録に失敗するのはタグ名の誤りだけ(起動時に分かるべきプログラムエラー)。
	must(v.RegisterValidation("slug", func(fl validator.FieldLevel) bool { return reSlug.MatchString(fl.Field().String()) }))
	must(v.RegisterValidation("yearmonth", func(fl validator.FieldLevel) bool { return reYearMonth.MatchString(fl.Field().String()) }))
	return &requestValidator{v: v}
}

func must(err error) {
	if err != nil {
		panic(err)
	}
}

func (rv *requestValidator) Validate(i any) error {
	err := rv.v.Struct(i)
	if err == nil {
		return nil
	}
	var verrs validator.ValidationErrors
	if errors.As(err, &verrs) && len(verrs) > 0 {
		return errBadRequest(validationMessage(verrs[0]))
	}
	return err // 型の誤りなどプログラムエラー。500 になる。
}

// validationMessage は利用者に見せる日本語メッセージ(入力値は含めない)。
func validationMessage(fe validator.FieldError) string {
	name := fe.Field()
	switch fe.Tag() {
	case "required":
		return name + " は必須です。"
	case "min":
		return fmt.Sprintf("%s は %s 以上で指定してください。", name, fe.Param())
	case "max":
		return fmt.Sprintf("%s は %s 以下(文字列・配列は長さ)で指定してください。", name, fe.Param())
	case "oneof":
		return fmt.Sprintf("%s は %s のいずれかを指定してください。", name, strings.ReplaceAll(fe.Param(), " ", " / "))
	case "eq":
		return fmt.Sprintf("%s には %s を指定してください。", name, fe.Param())
	case "uuid":
		return name + " は UUID で指定してください。"
	case "slug":
		return name + " は英小文字・数字・ハイフンで指定してください。"
	case "yearmonth":
		return name + " は YYYY-MM 形式で指定してください。"
	case "unique":
		return name + " に重複があります。"
	}
	return name + " が不正です。"
}

// strictJSON は echo.JSONSerializer。リクエストの未知のフィールドを拒否する
// (氏名・連絡先など、面接練習に不要な項目を受け取らない。仕様 §7.2)。
type strictJSON struct{ echo.DefaultJSONSerializer }

func (strictJSON) Deserialize(c *echo.Context, target any) error {
	body, err := io.ReadAll(c.Request().Body)
	if err != nil {
		return echo.ErrBadRequest.Wrap(err)
	}
	dec := json.NewDecoder(bytes.NewReader(body))
	dec.DisallowUnknownFields()
	if err := dec.Decode(target); err != nil {
		return echo.ErrBadRequest.Wrap(err)
	}
	if _, err := dec.Token(); !errors.Is(err, io.EOF) { // 末尾に余分な内容がある
		return echo.ErrBadRequest.Wrap(errors.New("trailing data"))
	}
	return nil
}
