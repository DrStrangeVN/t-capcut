// language: Rust, file: native/tcapcut-engine-rs/src/catalogs.rs, runtime: Tokio/macOS arm64, target: T-CapCut Rust Engine
use std::collections::HashMap;
use std::fs;
use std::path::Path;

use serde::Deserialize;
use serde_json::{Value, json};

#[derive(Debug, Clone, Default)]
pub struct CatalogRegistry {
    pub catalogs: HashMap<String, Vec<Value>>,
    pub default_brand_kits: Vec<Value>,
    pub mcp_tools: Vec<Value>,
    pub mcp_resources: Vec<Value>,
    pub mcp_prompts: Vec<Value>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct FullCatalogFile {
    catalogs: HashMap<String, Vec<Value>>,
    #[serde(default)]
    default_brand_kits: Vec<Value>,
}

#[derive(Debug, Deserialize)]
struct McpManifestFile {
    #[serde(default)]
    tools: Vec<Value>,
    #[serde(default)]
    resources: Vec<Value>,
    #[serde(default)]
    prompts: Vec<Value>,
}

fn fold_search(text: &str) -> String {
    text.to_lowercase()
        .chars()
        .filter(|c| !('\u{300}'..='\u{36f}').contains(c))
        .map(|c| match c {
            'đ' => 'd',
            c if "àáạảãâầấậẩẫăằắặẳẵ".contains(c) => 'a',
            c if "èéẹẻẽêềếệểễ".contains(c) => 'e',
            c if "ìíịỉĩ".contains(c) => 'i',
            c if "òóọỏõôồốộổỗơờớợởỡ".contains(c) => 'o',
            c if "ùúụủũưừứựửữ".contains(c) => 'u',
            c if "ỳýỵỷỹ".contains(c) => 'y',
            _ => c,
        })
        .collect()
}

impl CatalogRegistry {
    pub fn load(presets_assets_dir: &Path) -> Self {
        let cat_dir = presets_assets_dir.join("catalogs");
        let mut reg = Self::default();

        if let Ok(raw) = fs::read_to_string(cat_dir.join("full-catalog-index.json"))
            && let Ok(parsed) = serde_json::from_str::<FullCatalogFile>(&raw)
        {
            reg.catalogs = parsed.catalogs;
            reg.default_brand_kits = parsed.default_brand_kits;
        }

        // Fallback to raw CapCut cloned JSON catalogs if full-catalog-index.json wasn't generated yet
        if reg.catalogs.is_empty() {
            for (key, file) in [
                ("luts", "capcut-cloned-luts.json"),
                ("stickers", "capcut-cloned-stickers.json"),
                ("templates", "capcut-cloned-templates.json"),
            ] {
                if let Ok(raw) = fs::read_to_string(cat_dir.join(file))
                    && let Ok(arr) = serde_json::from_str::<Vec<Value>>(&raw)
                {
                    reg.catalogs.insert(key.to_string(), arr);
                }
            }
        }

        if let Ok(raw) = fs::read_to_string(cat_dir.join("mcp-tools-manifest.json"))
            && let Ok(parsed) = serde_json::from_str::<McpManifestFile>(&raw)
        {
            reg.mcp_tools = parsed.tools;
            reg.mcp_resources = parsed.resources;
            reg.mcp_prompts = parsed.prompts;
        }

        if reg.mcp_tools.is_empty() {
            reg.mcp_tools = fallback_core_tools();
        }
        if reg.mcp_resources.is_empty() {
            reg.mcp_resources = fallback_resources();
        }
        reg
    }

    pub fn search(
        &self,
        catalog: &str,
        query: Option<&str>,
        category: Option<&str>,
        limit: usize,
        offset: usize,
    ) -> Value {
        let items = self.catalogs.get(catalog).map(Vec::as_slice).unwrap_or(&[]);
        let q_lower = query
            .map(|s| fold_search(s.trim()))
            .filter(|s| !s.is_empty());
        let cat_lower = category
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| !s.is_empty());

        let filtered: Vec<&Value> = items
            .iter()
            .filter(|item| {
                if let Some(ref cat) = cat_lower {
                    let c = item
                        .get("category")
                        .and_then(Value::as_str)
                        .unwrap_or("")
                        .to_ascii_lowercase();
                    let cl = item
                        .get("categoryLabel")
                        .and_then(Value::as_str)
                        .unwrap_or("")
                        .to_ascii_lowercase();
                    if c != *cat && !cl.contains(cat.as_str()) {
                        return false;
                    }
                }
                if let Some(ref q) = q_lower {
                    let hay = format!(
                        "{} {} {} {} {}",
                        item.get("id").and_then(Value::as_str).unwrap_or(""),
                        item.get("name").and_then(Value::as_str).unwrap_or(""),
                        item.get("title").and_then(Value::as_str).unwrap_or(""),
                        item.get("categoryLabel")
                            .and_then(Value::as_str)
                            .unwrap_or(""),
                        item.get("desc").and_then(Value::as_str).unwrap_or(""),
                    );
                    let hay = fold_search(&hay);
                    if !q.split_whitespace().all(|word| hay.contains(word)) {
                        return false;
                    }
                }
                true
            })
            .collect();

        let total_count = filtered.len();
        let capped_limit = limit.clamp(1, 80);
        let page: Vec<Value> = filtered
            .into_iter()
            .skip(offset)
            .take(capped_limit)
            .cloned()
            .collect();
        let returned_count = page.len();
        let has_more = offset.saturating_add(returned_count) < total_count;

        json!({
            "catalog": catalog,
            "total_count": total_count,
            "returned_count": returned_count,
            "offset": offset,
            "has_more": has_more,
            "items": page
        })
    }

    pub fn summary(&self) -> Value {
        let len = |k: &str| self.catalogs.get(k).map_or(0, Vec::len);
        json!({
            "vfx": len("vfx"),
            "bodyFx": len("body_fx"),
            "transitions": len("transitions"),
            "luts": len("luts"),
            "textPresets": len("text"),
            "textTemplates": len("text_templates"),
            "stickers": len("stickers"),
            "fonts": len("fonts"),
            "music": len("music"),
            "sfx": len("sfx"),
            "stockMedia": len("stock"),
            "templates": len("templates"),
            "subTemplates": len("sub_templates"),
            "animations": len("animations")
        })
    }

    pub fn find_preset(&self, catalog: &str, preset_id: &str) -> Option<&Value> {
        self.catalogs
            .get(catalog)?
            .iter()
            .find(|item| item.get("id").and_then(Value::as_str) == Some(preset_id))
    }
}

fn fallback_core_tools() -> Vec<Value> {
    vec![
        json!({
            "name": "tcapcut_list_projects",
            "description": "List all T-CapCut projects stored in local SQLite.",
            "inputSchema": { "type": "object", "properties": {} },
            "annotations": { "title": "List Projects", "readOnlyHint": true, "destructiveHint": false }
        }),
        json!({
            "name": "tcapcut_search_presets",
            "description": "Search offline CapCut Vault & Studio preset catalogs.",
            "inputSchema": { "type": "object", "properties": { "catalog": { "type": "string" }, "query": { "type": "string" }, "limit": { "type": "number" } }, "required": ["catalog"] },
            "annotations": { "title": "Search Offline Catalogs", "readOnlyHint": true, "destructiveHint": false }
        }),
        json!({
            "name": "tcapcut_get_job_status",
            "description": "Check status of async MCP background jobs.",
            "inputSchema": { "type": "object", "properties": { "jobId": { "type": "string" } } },
            "annotations": { "title": "Get Async MCP Job Status", "readOnlyHint": true, "destructiveHint": false }
        }),
    ]
}

fn fallback_resources() -> Vec<Value> {
    vec![
        json!({ "uri": "tcapcut://projects", "name": "T-CapCut Projects List", "mimeType": "application/json" }),
        json!({ "uri": "tcapcut://catalog/summary", "name": "Catalog Summary", "mimeType": "application/json" }),
        json!({ "uri": "tcapcut://capabilities", "name": "Capabilities", "mimeType": "application/json" }),
        json!({ "uri": "tcapcut://brand-kits", "name": "Brand Kits", "mimeType": "application/json" }),
    ]
}

#[cfg(test)]
mod template_tests {
    use super::*;
    #[test]
    fn search_vietnamese_shots_without_accents() {
        let mut registry = CatalogRegistry::default();
        registry.catalogs.insert(
            "templates".into(),
            vec![json!({"name":"Đổi góc phòng","desc":"Để nắng vào nhà"})],
        );
        let found = registry.search("templates", Some("PHONG doi"), None, 10, 0);
        assert_eq!(found["total_count"], 1);
        let empty = registry.search("templates", None, None, 10, usize::MAX);
        assert_eq!(empty["returned_count"], 0);
    }
}
