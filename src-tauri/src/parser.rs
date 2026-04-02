use std::fs;
use std::path::Path;
use std::sync::LazyLock;

use pulldown_cmark::{html, CowStr, Event, Options, Parser, Tag, TagEnd};
use serde::Serialize;

use crate::highlight::highlight_code_blocks;

static MD_OPTIONS: LazyLock<Options> = LazyLock::new(|| {
    Options::ENABLE_TABLES
        | Options::ENABLE_STRIKETHROUGH
        | Options::ENABLE_TASKLISTS
        | Options::ENABLE_FOOTNOTES
        | Options::ENABLE_HEADING_ATTRIBUTES
});

const MAX_MARKDOWN_BYTES: u64 = 8 * 1024 * 1024;

/// A markdown file that has been read from disk and rendered to HTML.
#[derive(Debug, Clone, Serialize)]
pub struct ParsedDocument {
    pub name: String,
    pub path: String,
    pub html: String,
}

/// Converts a markdown string to HTML with syntax-highlighted code blocks
/// and auto-generated heading IDs for anchor navigation.
pub fn parse_markdown(source: &str) -> String {
    let parser = Parser::new_ext(source, *MD_OPTIONS);
    let events = highlight_code_blocks(parser);
    let events = add_heading_ids(events);

    let mut html_output = String::with_capacity(source.len() * 4);
    html::push_html(&mut html_output, events.into_iter());
    html_output
}

/// Walks the event stream and ensures every heading has an `id` attribute.
/// Headings with an explicit `{#custom-id}` keep it; others get an
/// auto-generated slug derived from the heading's text content.
fn add_heading_ids(events: Vec<Event<'_>>) -> Vec<Event<'_>> {
    let mut out = Vec::with_capacity(events.len());
    let mut iter = events.into_iter();

    while let Some(event) = iter.next() {
        match event {
            Event::Start(Tag::Heading {
                level,
                id,
                classes,
                attrs,
            }) => {
                let mut inner = Vec::new();
                let mut text = String::new();

                for ev in iter.by_ref() {
                    match &ev {
                        Event::End(TagEnd::Heading(_)) => {
                            let final_id = Some(id.unwrap_or_else(|| {
                                CowStr::Boxed(slugify(&text).into_boxed_str())
                            }));
                            out.push(Event::Start(Tag::Heading {
                                level,
                                id: final_id,
                                classes,
                                attrs,
                            }));
                            out.append(&mut inner);
                            out.push(ev);
                            break;
                        }
                        Event::Text(t) | Event::Code(t) => {
                            text.push_str(t);
                            inner.push(ev);
                        }
                        _ => {
                            inner.push(ev);
                        }
                    }
                }
            }
            other => out.push(other),
        }
    }
    out
}

fn slugify(text: &str) -> String {
    let lower = text.to_lowercase();
    let mut slug = String::with_capacity(lower.len());
    let mut prev_sep = true;

    for c in lower.chars() {
        if c.is_alphanumeric() || c == '_' {
            slug.push(c);
            prev_sep = false;
        } else if !prev_sep {
            slug.push('-');
            prev_sep = true;
        }
    }

    if slug.ends_with('-') {
        slug.pop();
    }
    slug
}

/// Reads a markdown file from `path`, validates its size, and returns the
/// parsed document. Fails if the file cannot be read or exceeds the size limit.
pub fn parse_file(path: &Path) -> Result<ParsedDocument, String> {
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "untitled".into());
    let path_str = path.to_string_lossy().to_string();

    let metadata =
        fs::metadata(path).map_err(|e| format!("Failed to stat '{}': {}", path.display(), e))?;
    if metadata.len() > MAX_MARKDOWN_BYTES {
        return Err(format!(
            "File exceeds maximum supported size ({} MiB)",
            MAX_MARKDOWN_BYTES / (1024 * 1024)
        ));
    }

    let source = fs::read_to_string(path)
        .map_err(|e| format!("Failed to read '{}': {}", path.display(), e))?;

    let html = parse_markdown(&source);

    Ok(ParsedDocument {
        name,
        path: path_str,
        html,
    })
}

#[cfg(test)]
mod tests {
    use super::{parse_markdown, slugify};

    #[test]
    fn passes_through_inline_html() {
        let rendered = parse_markdown("Hello\n\n<details><summary>More</summary>\n\nHidden\n\n</details>");
        assert!(rendered.contains("<p>Hello</p>"));
        assert!(rendered.contains("<details>"));
        assert!(rendered.contains("<summary>More</summary>"));
    }

    #[test]
    fn keeps_markdown_code_blocks() {
        let rendered = parse_markdown("```rust\nlet x = 1;\n```");
        assert!(rendered.contains("code-block"));
        assert!(rendered.contains("code-lang"));
    }

    #[test]
    fn heading_gets_auto_generated_id() {
        let rendered = parse_markdown("## Getting Started");
        assert!(
            rendered.contains(r#"id="getting-started"#),
            "expected id on heading, got: {rendered}"
        );
    }

    #[test]
    fn heading_preserves_explicit_id() {
        let rendered = parse_markdown("## Custom Heading {#my-id}");
        assert!(
            rendered.contains(r#"id="my-id"#),
            "expected explicit id, got: {rendered}"
        );
    }

    #[test]
    fn heading_slug_handles_special_chars() {
        let rendered = parse_markdown("## 01. Getting Started & Rust Mindset!");
        assert!(
            rendered.contains(r#"id="01-getting-started-rust-mindset"#),
            "expected slugified id, got: {rendered}"
        );
    }

    #[test]
    fn heading_with_inline_code_includes_code_text() {
        let rendered = parse_markdown("## The `main` function");
        assert!(
            rendered.contains(r#"id="the-main-function"#),
            "expected code text in slug, got: {rendered}"
        );
    }

    #[test]
    fn slugify_basic() {
        assert_eq!(slugify("Getting Started"), "getting-started");
    }

    #[test]
    fn slugify_with_numbers_and_punctuation() {
        assert_eq!(
            slugify("01. Getting Started & Rust Mindset!"),
            "01-getting-started-rust-mindset"
        );
    }

    #[test]
    fn slugify_preserves_underscores() {
        assert_eq!(slugify("my_variable name"), "my_variable-name");
    }

    #[test]
    fn slugify_empty() {
        assert_eq!(slugify(""), "");
    }
}
