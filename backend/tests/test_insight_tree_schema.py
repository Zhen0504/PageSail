import unittest

from app.schemas.insight_tree import InsightTreeNode


class InsightTreeSchemaTest(unittest.TestCase):
    def test_node_doc_ids_default_is_not_shared(self):
        first = InsightTreeNode(id="n1", label="第一节点")
        second = InsightTreeNode(id="n2", label="第二节点")

        first.doc_ids.append("doc-1")

        self.assertEqual(first.doc_ids, ["doc-1"])
        self.assertEqual(second.doc_ids, [])


if __name__ == "__main__":
    unittest.main()
