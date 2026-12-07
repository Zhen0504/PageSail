"""WA-Q4 静态约束：业务层（app/api、app/services）不得裸用未包裹的 Supabase 客户端。

每个 `get_supabase_client()` 调用都必须包在 `scoped_client(...)` 里，确保所有对租户表的
访问都自动按 device_uuid 隔离——新增/重构查询无法绕过设备作用域（裸用会被本测试拦截）。
这是对应 WA-Q4 验收第 1 条「裸 client.table 被静态约束或评审拦截」的可执行版本。
"""

import unittest
from pathlib import Path


_APP_DIR = Path(__file__).resolve().parents[1] / "app"


def _business_py_files():
    files = []
    for subdir in ("api", "services"):
        files.extend((_APP_DIR / subdir).rglob("*.py"))
    return [f for f in files if "__pycache__" not in str(f)]


def _unscoped_supabase_lines(source: str):
    """返回 (行号, 内容)：调用了 get_supabase_client() 却未包 scoped_client() 的代码行。"""
    offenders = []
    for lineno, line in enumerate(source.splitlines(), start=1):
        if "get_supabase_client()" not in line:
            continue
        if "scoped_client(" in line:
            continue
        stripped = line.strip()
        if stripped.startswith(("#", "from ", "import ")):
            continue
        offenders.append((lineno, stripped))
    return offenders


class TenantIsolationGuardTest(unittest.TestCase):
    def test_no_unscoped_supabase_client_in_business_layer(self):
        offenders = {}
        for path in _business_py_files():
            bad = _unscoped_supabase_lines(path.read_text(encoding="utf-8"))
            if bad:
                offenders[path.name] = bad
        self.assertEqual(
            offenders,
            {},
            f"发现未包裹 scoped_client 的 get_supabase_client()，可能绕过租户隔离：{offenders}",
        )

    def test_guard_detects_bare_usage(self):
        # 正向对照：裸用必须被判违规，包裹后必须通过——证明本守卫确实有牙。
        self.assertTrue(_unscoped_supabase_lines("    client = get_supabase_client()"))
        self.assertEqual(
            _unscoped_supabase_lines("    client = scoped_client(get_supabase_client(), device_uuid)"),
            [],
        )

    def test_business_layer_actually_uses_supabase(self):
        # 防止守卫因扫描路径错误而「空跑成功」：至少应扫到若干被包裹的调用点。
        wrapped = 0
        for path in _business_py_files():
            for line in path.read_text(encoding="utf-8").splitlines():
                if "get_supabase_client()" in line and "scoped_client(" in line:
                    wrapped += 1
        self.assertGreaterEqual(wrapped, 20)


if __name__ == "__main__":
    unittest.main()
