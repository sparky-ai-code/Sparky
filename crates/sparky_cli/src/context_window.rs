use anyhow::{anyhow, ensure, Result};

/// Apply suffixes as decimal shifts, not floating-point multipliers. For
/// example, 1.001k means exactly 1001 even though 1.001_f64 * 1000.0 is less.
pub(super) fn parse_context_window_tokens(value: Option<&str>) -> Result<Option<usize>> {
    let Some(value) = value.map(str::trim).filter(|value| !value.is_empty()) else {
        return Ok(None);
    };
    let normalized = value.to_ascii_lowercase().replace(',', "");
    let (number, scale) = [("b", 9), ("m", 6), ("k", 3), ("tokens", 0), ("token", 0)]
        .into_iter()
        .find_map(|(suffix, scale)| normalized.strip_suffix(suffix).map(|n| (n.trim(), scale)))
        .unwrap_or((&normalized, 0));

    let invalid = || anyhow!("Invalid context window '{value}'");
    let too_large = || anyhow!("Context window is too large for this platform");
    let number = number.strip_prefix('+').unwrap_or(number);
    // Keep scientific notation accepted by the previous number parser.
    let (mantissa, exponent) = match number.split_once('e') {
        Some((mantissa, exponent)) => (mantissa, exponent.parse::<i32>().map_err(|_| invalid())?),
        None => (number, 0),
    };
    let (whole, fraction) = mantissa.split_once('.').unwrap_or((mantissa, ""));
    let digits = format!("{whole}{fraction}");
    ensure!(
        !digits.is_empty() && digits.bytes().all(|byte| byte.is_ascii_digit()),
        "Invalid context window '{value}'"
    );

    // Removing insignificant zeros before parsing also handles inputs such as
    // "<usize::MAX>.000" without overflowing an intermediate significand.
    let significant = digits.trim_end_matches('0');
    let shift = i64::from(exponent) + scale + (digits.len() - significant.len()) as i64
        - fraction.len() as i64;
    ensure!(
        !significant.is_empty() && shift >= 0,
        "Context window must be a positive whole number of tokens"
    );
    let factor = 10usize
        .checked_pow(u32::try_from(shift).map_err(|_| too_large())?)
        .ok_or_else(too_large)?;
    let tokens = significant
        .parse::<usize>()
        .ok()
        .and_then(|n| n.checked_mul(factor))
        .ok_or_else(too_large)?;
    Ok(Some(tokens))
}

#[cfg(test)]
mod tests {
    use super::parse_context_window_tokens as parse;

    #[test]
    fn optional_and_legacy_spellings() {
        for input in [None, Some(""), Some("  ")] {
            assert_eq!(parse(input).unwrap(), None);
        }
        for input in ["128,000 tokens", "128K", "0.128m", "1.28E5", "  +128 k "] {
            assert_eq!(parse(Some(input)).unwrap(), Some(128_000), "{input}");
        }
        assert_eq!(parse(Some("1 token")).unwrap(), Some(1));
    }

    #[test]
    fn decimal_shifts_are_exact() {
        for (input, expected) in [
            ("1.001k", 1_001),
            ("1.000001M", 1_000_001),
            (".000000001b", 1),
            ("1200000000000000000000e-20", 12),
        ] {
            assert_eq!(parse(Some(input)).unwrap(), Some(expected), "{input}");
        }
    }

    #[test]
    fn invalid_or_fractional_counts_are_not_rounded() {
        for input in [
            "0",
            "0.000k",
            "-20",
            "0.1",
            "1.0001k",
            "1.00000000000000001",
            "NaN",
            "inf",
            "k",
            ".",
            "1..0",
            "1e",
        ] {
            assert!(parse(Some(input)).is_err(), "{input}");
        }
    }

    #[test]
    fn integer_limits_are_checked_exactly() {
        let max = usize::MAX;
        assert_eq!(parse(Some(&format!("{max}.000"))).unwrap(), Some(max));
        assert_eq!(parse(Some(&(max - 1).to_string())).unwrap(), Some(max - 1));
        assert!(parse(Some(&(max as u128 + 1).to_string())).is_err());
        assert!(parse(Some(&format!("{max}k"))).is_err());
        assert!(parse(Some("1e2147483647")).is_err());
    }
}
