use sparky_ai::{ContentPart, Message};

#[test]
fn visible_text_preserves_spacing_and_does_not_render_other_content() {
    let mut result = Message::tool_result("test", "structured fallback", false);
    assert_eq!(result.text(), "structured fallback");

    result.content = vec![
        ContentPart::Image {
            data: "YWJj".into(),
            mime_type: "image/png".into(),
        },
        ContentPart::ProviderState {
            provider: "fake-fixture".into(),
            data: serde_json::json!("not displayed"),
        },
        ContentPart::Thinking {
            thinking: "internal".into(),
            signature: None,
        },
    ];
    assert_eq!(result.text(), "");

    result.content.push(ContentPart::Text {
        text: "café 🪐".into(),
    });
    assert_eq!(result.text(), "café 🪐");
    result.content.insert(
        1,
        ContentPart::Text {
            text: String::new(),
        },
    );
    result.content.push(ContentPart::Text {
        text: "next\nline".into(),
    });
    result.content.push(ContentPart::Text {
        text: String::new(),
    });
    assert_eq!(result.text(), "\ncafé 🪐\nnext\nline\n");
}
