use serde::Serialize;

pub const APP_NAME: &str = "VYRO";
pub const TAGLINE: &str = "Create Without Limits.";
pub const APP_VERSION: &str = env!("CARGO_PKG_VERSION");
pub const LOGO_PLACEHOLDER_ACTIVE: bool = false;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrandIdentity {
    pub name: &'static str,
    pub tagline: &'static str,
    pub version: &'static str,
    pub logo_placeholder_active: bool,
    pub offline_first: bool,
}

pub fn get_brand() -> BrandIdentity {
    BrandIdentity {
        name: APP_NAME,
        tagline: TAGLINE,
        version: APP_VERSION,
        logo_placeholder_active: LOGO_PLACEHOLDER_ACTIVE,
        offline_first: true,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn brand_identity_matches_vyro_spec() {
        let brand = get_brand();
        assert_eq!(brand.name, "VYRO");
        assert_eq!(brand.tagline, "Create Without Limits.");
        assert!(brand.offline_first);
        assert!(!brand.logo_placeholder_active);
    }
}
