import json
import unittest

from app.services.vectorizer_service import build_image_reference_metadata


class VectorizerImageReferenceMetadataTest(unittest.TestCase):
    def test_build_image_reference_metadata_keeps_stable_preview(self):
        metadata = build_image_reference_metadata(
            [
                {
                    "image_url": "https://oss.example.com/a.jpg",
                    "page_index": 1,
                    "caption": "图一：总体结构",
                },
                {
                    "image_url": "https://oss.example.com/b.jpg",
                    "page_index": 3,
                    "caption": "图二：流程细节",
                },
            ]
        )

        self.assertEqual(metadata["has_images"], 1)
        self.assertEqual(metadata["image_ref_count"], 2)
        preview = json.loads(metadata["image_ref_preview"])
        self.assertEqual(preview[0]["page_index"], 1)
        self.assertEqual(preview[0]["caption"], "图一：总体结构")
        self.assertEqual(preview[1]["image_url"], "https://oss.example.com/b.jpg")


if __name__ == "__main__":
    unittest.main()
