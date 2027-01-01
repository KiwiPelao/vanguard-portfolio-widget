use crate::types::{
    parse_or_migrate_config, DriveTokens, HoldingsCacheFile, NavCacheFile, PortfolioConfigV2,
    WidgetError, WindowGeometry, CACHE_TTL_SECONDS, HOLDINGS_CACHE_TTL_SECONDS,
};
use chrono::{DateTime, Utc};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone)]
pub struct LocalStorage {
    base_dir: PathBuf,
}

impl LocalStorage {
    pub fn new(base_dir: PathBuf) -> Self {
        Self { base_dir }
    }

    fn ensure_dir(&self) -> Result<(), WidgetError> {
        fs::create_dir_all(&self.base_dir)?;
        Ok(())
    }

    pub fn base_dir(&self) -> &Path {
        &self.base_dir
    }

    pub fn nav_cache_path(&self) -> PathBuf {
        self.base_dir.join("nav_cache.json")
    }

    pub fn holdings_cache_path(&self) -> PathBuf {
        self.base_dir.join("holdings_cache.json")
    }

    pub fn config_path(&self) -> PathBuf {
        self.base_dir.join("portfolio.json")
    }

    pub fn config_backup_path(&self) -> PathBuf {
        self.base_dir.join("portfolio.backup.json")
    }

    pub fn config_v1_backup_path(&self) -> PathBuf {
        self.base_dir.join("portfolio.v1.backup.json")
    }

    pub fn drive_tokens_path(&self) -> PathBuf {
        self.base_dir.join("drive_tokens.json")
    }

    pub fn window_geometry_path(&self) -> PathBuf {
        self.base_dir.join("window_geometry.json")
    }

    pub fn load_nav_cache(&self) -> Option<NavCacheFile> {
        let content = fs::read_to_string(self.nav_cache_path()).ok()?;
        serde_json::from_str::<NavCacheFile>(&content).ok()
    }

    pub fn save_nav_cache(&self, cache: &NavCacheFile) -> Result<(), WidgetError> {
        self.ensure_dir()?;
        let json = serde_json::to_string(cache)?;
        fs::write(self.nav_cache_path(), json)?;
        Ok(())
    }

    pub fn load_holdings_cache(&self) -> HoldingsCacheFile {
        fs::read_to_string(self.holdings_cache_path())
            .ok()
            .and_then(|c| serde_json::from_str::<HoldingsCacheFile>(&c).ok())
            .unwrap_or_default()
    }

    pub fn save_holdings_cache(&self, cache: &HoldingsCacheFile) -> Result<(), WidgetError> {
        self.ensure_dir()?;
        let json = serde_json::to_string(cache)?;
        fs::write(self.holdings_cache_path(), json)?;
        Ok(())
    }

    pub fn is_holdings_fresh(fetched_at: &str, now: DateTime<Utc>) -> bool {
        if let Ok(ts) = DateTime::parse_from_rfc3339(fetched_at) {
            let age = now.signed_duration_since(ts.with_timezone(&Utc)).num_seconds();
            return (0..=HOLDINGS_CACHE_TTL_SECONDS).contains(&age);
        }
        false
    }

    pub fn is_cache_fresh(cache: &NavCacheFile, now: DateTime<Utc>) -> bool {
        if let Ok(ts) = DateTime::parse_from_rfc3339(&cache.fetched_at) {
            let age = now.signed_duration_since(ts.with_timezone(&Utc)).num_seconds();
            return (0..=CACHE_TTL_SECONDS).contains(&age);
        }
        false
    }

    pub fn load_config(&self) -> PortfolioConfigV2 {
        if let Ok(content) = fs::read_to_string(self.config_path()) {
            if let Ok((cfg, migrated_from_v1)) = parse_or_migrate_config(&content) {
                if migrated_from_v1 {
                    let _ = self.ensure_dir();
                    let _ = fs::write(self.config_v1_backup_path(), &content);
                    let _ = self.save_config(&cfg);
                }
                return cfg;
            }
        }
        PortfolioConfigV2::default()
    }

    pub fn save_config(&self, cfg: &PortfolioConfigV2) -> Result<(), WidgetError> {
        self.ensure_dir()?;
        let json = serde_json::to_string_pretty(cfg)?;
        fs::write(self.config_path(), json)?;
        Ok(())
    }

    pub fn backup_config(&self, cfg: &PortfolioConfigV2) -> Result<(), WidgetError> {
        self.ensure_dir()?;
        let json = serde_json::to_string_pretty(cfg)?;
        fs::write(self.config_backup_path(), json)?;
        Ok(())
    }

    pub fn load_drive_tokens(&self) -> Option<DriveTokens> {
        let content = fs::read_to_string(self.drive_tokens_path()).ok()?;
        serde_json::from_str::<DriveTokens>(&content).ok()
    }

    pub fn save_drive_tokens(&self, tokens: &DriveTokens) -> Result<(), WidgetError> {
        self.ensure_dir()?;
        let json = serde_json::to_string_pretty(tokens)?;
        fs::write(self.drive_tokens_path(), json)?;
        Ok(())
    }

    pub fn clear_drive_tokens(&self) -> Result<(), WidgetError> {
        let p = self.drive_tokens_path();
        if p.exists() {
            fs::remove_file(p)?;
        }
        Ok(())
    }

    pub fn load_window_geometry(&self) -> Option<WindowGeometry> {
        let content = fs::read_to_string(self.window_geometry_path()).ok()?;
        serde_json::from_str::<WindowGeometry>(&content).ok()
    }

    pub fn save_window_geometry(&self, geo: &WindowGeometry) -> Result<(), WidgetError> {
        self.ensure_dir()?;
        let json = serde_json::to_string(geo)?;
        fs::write(self.window_geometry_path(), json)?;
        Ok(())
    }
}

/// Resolves local-vs-remote conflicts using ISO-8601 `updated_at` (last-write-wins).
pub fn resolve_config_conflict<'a>(
    local: &'a PortfolioConfigV2,
    remote: &'a PortfolioConfigV2,
) -> (&'static str, &'a PortfolioConfigV2) {
    let l_ts = DateTime::parse_from_rfc3339(&local.updated_at).ok();
    let r_ts = DateTime::parse_from_rfc3339(&remote.updated_at).ok();
    match (l_ts, r_ts) {
        (Some(l), Some(r)) if r > l => ("remote", remote),
        (None, Some(_)) => ("remote", remote),
        _ => ("local", local),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::Duration;
    use std::collections::BTreeMap;

    #[test]
    fn checks_cache_freshness_ttl() {
        let now = Utc::now();
        let fresh = NavCacheFile {
            fetched_at: (now - Duration::hours(1)).to_rfc3339(),
            series: BTreeMap::new(),
        };
        let stale = NavCacheFile {
            fetched_at: (now - Duration::hours(5)).to_rfc3339(),
            series: BTreeMap::new(),
        };
        assert!(LocalStorage::is_cache_fresh(&fresh, now));
        assert!(!LocalStorage::is_cache_fresh(&stale, now));
    }

    #[test]
    fn resolves_drive_conflict_by_updated_at() {
        let mut local = PortfolioConfigV2::default();
        let mut remote = PortfolioConfigV2::default();
        local.updated_at = "2026-12-30T10:00:00Z".to_string();
        remote.updated_at = "2026-12-31T12:00:00Z".to_string();
        let (winner, chosen) = resolve_config_conflict(&local, &remote);
        assert_eq!(winner, "remote");
        assert_eq!(chosen.updated_at, remote.updated_at);
    }

    #[test]
    fn migrates_legacy_v1_config_losslessly() {
        let v1_json = r#"{
            "schemaVersion": 1,
            "updatedAt": "2026-12-31T14:51:00Z",
            "portfolioName": "Mi Cartera Familiar",
            "currency": "EUR",
            "display": {
                "defaultMode": "eur",
                "defaultRange": "1A",
                "backgroundOpacity": 0.95,
                "windowMode": "desktop_pinned",
                "lockedPosition": false
            },
            "contributions": { "totalContributedEur": 25000.0 },
            "funds": [
                { "isin": "IE00BFPM9V94", "targetWeight": 1.0, "shares": 40.5 }
            ]
        }"#;
        let (cfg, migrated) = parse_or_migrate_config(v1_json).unwrap();
        assert!(migrated);
        assert_eq!(cfg.schema_version, 2);
        assert_eq!(cfg.display.window_mode, "normal");
        assert_eq!(cfg.portfolios[0].name, "Mi Cartera Familiar");
        assert_eq!(cfg.portfolios[0].contributions.total_contributed_eur, 25000.0);
        assert_eq!(cfg.portfolios[0].funds[0].shares, 40.5);
        assert_eq!(cfg.portfolios[0].funds[0].symbol, "0P00011HBK.F");
    }
}
