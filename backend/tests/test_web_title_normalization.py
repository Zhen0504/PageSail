import unittest

from app.services.web_content_cleaner_service import normalize_web_document_title


class WebTitleNormalizationTest(unittest.TestCase):
    def test_removes_markdown_image_and_navigation_noise(self):
        self.assertEqual(
            normalize_web_document_title(
                "![Image 1](https://example.com/logo.png) [跳至主要内容](#main) SQLite",
                "https://sqlite.org/lang.html",
            ),
            "SQLite",
        )

    def test_falls_back_to_host_and_path_for_empty_or_unsafe_title(self):
        self.assertEqual(
            normalize_web_document_title(
                "[](javascript:void(0))",
                "https://developer.android.com/develop/ui",
            ),
            "Android Developers · develop",
        )

    def test_skips_standalone_image_noise(self):
        self.assertEqual(
            normalize_web_document_title("Image 12", "https://sqlite.org/lang.html"),
            "SQLite · lang",
        )


if __name__ == "__main__":
    unittest.main()
