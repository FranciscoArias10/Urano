//! Outline of a note: only the parts search-independent features need (links, tags, code
//! fences and frontmatter). The window keeps the outline of every note in memory instead of
//! its text, which is read from disk when something needs it.
//!
//! The outline is itself Markdown: the link, tag and graph parsers of the frontend give the
//! same result on it as on the full text. `src/utils/noteOutline.fixtures.json` checks both
//! sides of that promise.

/// Whitespace as JavaScript's `\s` understands it.
fn is_js_space(c: char) -> bool {
    (c.is_whitespace() && c != '\u{85}') || c == '\u{feff}'
}

pub fn note_outline(text: &str) -> String {
    let lines: Vec<&str> = text
        .split('\n')
        .map(|l| l.strip_suffix('\r').unwrap_or(l))
        .collect();
    let mut out = String::new();
    let mut start = 0;
    if lines[0] == "---" {
        if let Some(end) = lines.iter().skip(1).position(|l| *l == "---") {
            start = end + 2;
            for line in &lines[..start] {
                out.push_str(line);
                out.push('\n');
            }
        }
    }
    for line in &lines[start..] {
        let is_fence = line.contains("```") || line.contains("~~~");
        if !is_fence && !line.contains("[[") && !line.contains("](") && !line.contains('#') {
            continue;
        }
        // Lines with code or odd brackets are rare: copied whole instead of parsed
        if is_fence || line.contains('`') || line.contains("[[[") {
            out.push_str(line);
            out.push('\n');
        } else {
            push_line_tokens(line, &mut out);
        }
    }
    out.shrink_to_fit();
    out
}

/// Appends the links and tags of `line`, shortening the text between them.
fn push_line_tokens(line: &str, out: &mut String) {
    let mut gap_start = 0;
    let mut i = 0;
    let mut found = false;
    while i < line.len() {
        let after_token = found && i == gap_start;
        if let Some(end) = token_end(line, i, after_token) {
            push_gap(&line[gap_start..i], out);
            out.push_str(&line[i..end]);
            i = end;
            gap_start = end;
            found = true;
        } else {
            i += line[i..].chars().next().map_or(1, char::len_utf8);
        }
    }
    if found {
        out.push('\n');
    }
}

/// End of the link or tag that starts at `i`, if there is one.
fn token_end(line: &str, i: usize, after_token: bool) -> Option<usize> {
    let rest = &line[i..];
    let bracket = usize::from(rest.starts_with("!["));
    let link = &rest[bracket..];
    if link.starts_with("[[") {
        let close = link[2..].find(']')? + 2;
        if link[close..].starts_with("]]") {
            return Some(i + bracket + close + 2);
        }
        return None;
    }
    if link.starts_with('[') {
        let close = link.find(']')?;
        if !link[close..].starts_with("](") {
            return None;
        }
        return Some(i + bracket + close + link[close..].find(')')? + 1);
    }
    if rest.starts_with('#') {
        let preceded = after_token || line[..i].chars().next_back().is_none_or(is_js_space);
        let len = rest
            .find(|c: char| is_js_space(c) || c == '[' || c == ']')
            .unwrap_or(rest.len());
        if preceded && rest[..len].contains(|c| c != '#') {
            return Some(i + len);
        }
    }
    None
}

/// Keeps the first and last character of the text between two tokens: what touches a token
/// decides whether it is a tag.
fn push_gap(gap: &str, out: &mut String) {
    let mut chars = gap.chars();
    match (chars.next(), chars.next_back()) {
        (Some(first), Some(last)) if gap.chars().count() > 3 => {
            out.push(first);
            out.push(' ');
            out.push(last);
        }
        _ => out.push_str(gap),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde::{Deserialize, Serialize};

    #[derive(Serialize, Deserialize)]
    struct Fixture {
        text: String,
        #[serde(default)]
        outline: String,
    }

    /// Run with `URANO_UPDATE_FIXTURES=<file>` to write the outlines into that file.
    #[test]
    fn outlines_match_the_fixtures_shared_with_the_frontend() {
        if let Ok(path) = std::env::var("URANO_UPDATE_FIXTURES") {
            let raw = std::fs::read_to_string(&path).unwrap();
            let mut all: Vec<Fixture> = serde_json::from_str(&raw).unwrap();
            for f in &mut all {
                f.outline = note_outline(&f.text);
            }
            std::fs::write(&path, serde_json::to_string_pretty(&all).unwrap() + "\n").unwrap();
            return;
        }
        let raw = include_str!("../../../src/utils/noteOutline.fixtures.json");
        for f in serde_json::from_str::<Vec<Fixture>>(raw).unwrap() {
            assert_eq!(note_outline(&f.text), f.outline, "text: {:?}", f.text);
        }
    }

    #[test]
    fn plain_text_is_not_kept() {
        let text = format!("# Title\n\n{}[[A]] end\n\nMore text.\n", "word ".repeat(500));
        assert_eq!(note_outline(&text), "w  [[A]]\n");
        assert_eq!(note_outline(""), "");
    }
}
