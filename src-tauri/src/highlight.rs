use std::fmt::Write;
use std::sync::LazyLock;

use pulldown_cmark::{CodeBlockKind, CowStr, Event, Tag, TagEnd};
use syntect::easy::HighlightLines;
use syntect::highlighting::{FontStyle, Style, Theme, ThemeSet};
use syntect::parsing::{SyntaxReference, SyntaxSet};

static SYNTAX_SET: LazyLock<SyntaxSet> = LazyLock::new(SyntaxSet::load_defaults_newlines);
static THEME_SET: LazyLock<ThemeSet> = LazyLock::new(ThemeSet::load_defaults);

const THEME_NAME: &str = "base16-ocean.dark";
const MAX_HIGHLIGHTED_CODE_BYTES: usize = 256 * 1024;

/// Walks a pulldown-cmark event stream and replaces fenced code blocks
/// with pre-highlighted HTML from syntect.
pub fn highlight_code_blocks<'a>(events: impl Iterator<Item = Event<'a>>) -> Vec<Event<'a>> {
    let mut out: Vec<Event<'a>> = Vec::new();
    let mut code_buf: Option<(String, String)> = None;

    for event in events {
        match (&event, &mut code_buf) {
            (Event::Start(Tag::CodeBlock(kind)), None) => {
                let lang = match kind {
                    CodeBlockKind::Fenced(lang) => {
                        lang.split(',').next().unwrap_or("").trim().to_string()
                    }
                    CodeBlockKind::Indented => String::new(),
                };
                code_buf = Some((lang, String::new()));
            }
            (Event::Text(text), Some((_, ref mut buf))) => {
                buf.push_str(text);
            }
            (Event::End(TagEnd::CodeBlock), Some(_)) => {
                let (lang, code) = code_buf.take().unwrap();
                let html = render_highlighted(&lang, &code);
                out.push(Event::Html(CowStr::Boxed(html.into_boxed_str())));
            }
            _ => {
                out.push(event);
            }
        }
    }
    out
}

fn render_highlighted(lang: &str, code: &str) -> String {
    let syntax = resolve_syntax(lang);
    let theme = THEME_SET
        .themes
        .get(THEME_NAME)
        .expect("theme 'base16-ocean.dark' must exist in syntect defaults");

    let lang_label = if lang.is_empty() { "" } else { lang };
    let lang_badge = if lang_label.is_empty() {
        String::new()
    } else {
        format!(
            "<span class=\"code-lang\">{}</span>",
            html_escape(lang_label)
        )
    };

    // Avoid expensive tokenization for huge blocks and unknown/plaintext syntaxes.
    let can_highlight = !lang_label.is_empty()
        && code.len() <= MAX_HIGHLIGHTED_CODE_BYTES
        && syntax.name != "Plain Text";

    if !can_highlight {
        return format!(
            "<div class=\"code-block\">\
                {lang_badge}\
                <pre><code>{}</code></pre>\
            </div>",
            html_escape(code)
        );
    }

    match highlight_to_html(code, syntax, theme) {
        Some(highlighted_lines) => format!(
            "<div class=\"code-block\">\
                {lang_badge}\
                <pre>\
                    <code>{highlighted_lines}</code>\
                </pre>\
            </div>",
        ),
        None => format!(
            "<div class=\"code-block\">\
                {lang_badge}\
                <pre><code>{}</code></pre>\
            </div>",
            html_escape(code)
        ),
    }
}

fn resolve_syntax(lang: &str) -> &SyntaxReference {
    if lang.is_empty() {
        return SYNTAX_SET.find_syntax_plain_text();
    }
    SYNTAX_SET
        .find_syntax_by_token(lang)
        .unwrap_or_else(|| SYNTAX_SET.find_syntax_plain_text())
}

fn highlight_to_html(code: &str, syntax: &SyntaxReference, theme: &Theme) -> Option<String> {
    let mut h = HighlightLines::new(syntax, theme);
    let mut out = String::with_capacity(code.len() * 8);

    for line in code.lines() {
        let regions = h.highlight_line(line, &SYNTAX_SET).ok()?;
        for (style, text) in regions {
            write_styled_span(&mut out, &style, text);
        }
        out.push('\n');
    }

    if out.ends_with('\n') {
        out.pop();
    }
    Some(out)
}

fn write_styled_span(out: &mut String, style: &Style, text: &str) {
    let c = style.foreground;
    out.push_str("<span style=\"color:#");
    let _ = write!(out, "{:02x}{:02x}{:02x}", c.r, c.g, c.b);
    if style.font_style.contains(FontStyle::BOLD) {
        out.push_str(";font-weight:700");
    }
    if style.font_style.contains(FontStyle::ITALIC) {
        out.push_str(";font-style:italic");
    }
    out.push_str("\">");
    html_escape_into(out, text);
    out.push_str("</span>");
}

fn html_escape_into(out: &mut String, s: &str) {
    for ch in s.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#x27;"),
            _ => out.push(ch),
        }
    }
}

fn html_escape(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + s.len() / 4);
    html_escape_into(&mut out, s);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn html_escape_encodes_all_special_chars() {
        assert_eq!(html_escape("<div class=\"a\">b & c's</div>"), "&lt;div class=&quot;a&quot;&gt;b &amp; c&#x27;s&lt;/div&gt;");
    }

    #[test]
    fn html_escape_leaves_plain_text_unchanged() {
        assert_eq!(html_escape("hello world 123"), "hello world 123");
    }

    #[test]
    fn html_escape_handles_empty_string() {
        assert_eq!(html_escape(""), "");
    }

    #[test]
    fn resolve_syntax_falls_back_to_plain_text() {
        let syntax = resolve_syntax("");
        assert_eq!(syntax.name, "Plain Text");

        let syntax = resolve_syntax("not_a_real_language_xyz");
        assert_eq!(syntax.name, "Plain Text");
    }

    #[test]
    fn resolve_syntax_finds_known_languages() {
        let syntax = resolve_syntax("rust");
        assert_eq!(syntax.name, "Rust");

        let syntax = resolve_syntax("js");
        assert_eq!(syntax.name, "JavaScript");
    }

    #[test]
    fn render_highlighted_produces_code_block_div() {
        let html = render_highlighted("rust", "let x = 1;");
        assert!(html.contains("<div class=\"code-block\">"));
        assert!(html.contains("<span class=\"code-lang\">rust</span>"));
        assert!(html.contains("<pre>"));
    }

    #[test]
    fn render_highlighted_skips_tokenization_for_unknown_lang() {
        let html = render_highlighted("not_a_lang", "some code");
        assert!(html.contains("some code"));
        assert!(html.contains("<div class=\"code-block\">"));
    }

    #[test]
    fn render_highlighted_escapes_code_without_lang() {
        let html = render_highlighted("", "<script>alert(1)</script>");
        assert!(html.contains("&lt;script&gt;"));
        assert!(!html.contains("<script>"));
    }
}
