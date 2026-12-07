"""Quest 8.1 MinerU image asset discovery service."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
import json
import re
import tempfile
import zipfile
import uuid
from urllib.parse import quote

from app.services.mineru_parser_service import (
    MinerUParseError,
    MinerUTaskResult,
    _download_url_bytes,
    parse_document,
)
from app.utils.oss_client import upload_file


@dataclass(slots=True)
class MinerUImageAsset:
    index: int
    page_index: int
    relative_path: str
    caption: str | None
    footnote: str | None
    bbox: list[float] | None = None


@dataclass(slots=True)
class MinerUImageInspectionResult:
    source: str
    mode: str
    data_id: str
    full_zip_url: str
    zip_file_count: int
    image_files: list[str]
    image_assets: list[MinerUImageAsset]


@dataclass(slots=True)
class MinerUUploadedImageAsset(MinerUImageAsset):
    public_url: str = ""


@dataclass(slots=True)
class MinerUImageUploadResult:
    source: str
    mode: str
    data_id: str
    full_zip_url: str
    uploaded_assets: list[MinerUUploadedImageAsset]


def rewrite_markdown_image_urls(
    markdown_text: str,
    uploaded_assets: list[MinerUUploadedImageAsset],
) -> str:
    rewritten = markdown_text
    for asset in uploaded_assets:
        relative_path = asset.relative_path.strip()
        if not relative_path or not asset.public_url:
            continue
        path_variants = {
            relative_path,
            quote(relative_path, safe="/"),
            quote(relative_path, safe="/:"),
        }
        escaped_path = "|".join(re.escape(path) for path in path_variants if path)
        rewritten = re.sub(
            rf'(\]\()\s*<?(?:{escaped_path})>?\s*(\))',
            rf'\1{asset.public_url}\2',
            rewritten,
        )
        rewritten = re.sub(
            rf'(src=")(?:{escaped_path})(")',
            rf'\1{asset.public_url}\2',
            rewritten,
        )
        rewritten = re.sub(
            rf"(src=')(?:{escaped_path})(')",
            rf"\1{asset.public_url}\2",
            rewritten,
        )
    return rewritten


def _download_result_zip(full_zip_url: str) -> Path:
    content = _download_url_bytes(full_zip_url, operation="download image result zip")
    with tempfile.NamedTemporaryFile(suffix=".zip", delete=False) as tmp_file:
        tmp_path = Path(tmp_file.name)
        tmp_file.write(content)
    return tmp_path


def _result_to_image_source(result: MinerUTaskResult) -> str:
    return result.source or result.data_id


def _load_content_list(archive: zipfile.ZipFile) -> list:
    names = archive.namelist()
    candidates = ("content_list_v2.json",)
    for name in candidates:
        if name in names:
            raw = archive.read(name).decode("utf-8", errors="replace")
            data = json.loads(raw)
            if isinstance(data, list):
                return data
    for name in names:
        if name.lower().endswith("content_list_v2.json"):
            raw = archive.read(name).decode("utf-8", errors="replace")
            data = json.loads(raw)
            if isinstance(data, list):
                return data
    raise MinerUParseError("MinerU result zip missing content_list_v2.json")


def _flatten_text_nodes(nodes: list | None) -> str | None:
    if not isinstance(nodes, list) or not nodes:
        return None
    parts: list[str] = []
    for item in nodes:
        if not isinstance(item, dict):
            continue
        content = str(item.get("content", "")).strip()
        if content:
            parts.append(content)
    if not parts:
        return None
    return " ".join(parts).strip()


def inspect_image_assets(source: str | Path, *, data_id: str | None = None) -> MinerUImageInspectionResult:
    task_result = parse_document(source, data_id=data_id)
    return inspect_image_assets_from_task_result(task_result)


def inspect_image_assets_from_task_result(task_result: MinerUTaskResult) -> MinerUImageInspectionResult:
    if not task_result.full_zip_url:
        raise MinerUParseError("MinerU parse finished without full_zip_url, cannot inspect image assets")

    zip_path = _download_result_zip(task_result.full_zip_url)
    try:
        with zipfile.ZipFile(zip_path) as archive:
            names = archive.namelist()
            image_files = sorted(
                name for name in names if name.startswith("images/") and not name.endswith("/")
            )
            content_list = _load_content_list(archive)

            image_assets: list[MinerUImageAsset] = []
            image_index = 0
            for page_index, page in enumerate(content_list):
                if not isinstance(page, list):
                    continue
                for item in page:
                    if not isinstance(item, dict) or item.get("type") != "image":
                        continue
                    content = item.get("content", {})
                    if not isinstance(content, dict):
                        content = {}
                    image_source = content.get("image_source", {})
                    relative_path = ""
                    if isinstance(image_source, dict):
                        relative_path = str(image_source.get("path", "")).strip()
                    if not relative_path:
                        continue

                    image_index += 1
                    image_assets.append(
                        MinerUImageAsset(
                            index=image_index,
                            page_index=page_index,
                            relative_path=relative_path,
                            caption=_flatten_text_nodes(content.get("image_caption")),
                            footnote=_flatten_text_nodes(content.get("image_footnote")),
                            bbox=item.get("bbox") if isinstance(item.get("bbox"), list) else None,
                        )
                    )

            if not image_assets and image_files:
                image_assets = [
                    MinerUImageAsset(
                        index=index,
                        page_index=0,
                        relative_path=image_file,
                        caption=None,
                        footnote=None,
                        bbox=None,
                    )
                    for index, image_file in enumerate(image_files, start=1)
                ]

            return MinerUImageInspectionResult(
                source=_result_to_image_source(task_result),
                mode=task_result.mode,
                data_id=task_result.data_id,
                full_zip_url=task_result.full_zip_url,
                zip_file_count=len(names),
                image_files=image_files,
                image_assets=image_assets,
            )
    finally:
        zip_path.unlink(missing_ok=True)


def _build_image_object_key(relative_path: str) -> str:
    now = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    suffix = Path(relative_path).suffix or ".jpg"
    unique = uuid.uuid4().hex[:12]
    stem = Path(relative_path).stem[:48] or "image"
    return f"mineru-images/{now}-{unique}-{stem}{suffix}"


def upload_image_assets_to_oss(source: str | Path, *, data_id: str | None = None) -> MinerUImageUploadResult:
    inspection = inspect_image_assets(source, data_id=data_id)
    return upload_inspected_image_assets_to_oss(inspection)


def upload_image_assets_from_task_result(task_result: MinerUTaskResult) -> MinerUImageUploadResult:
    inspection = inspect_image_assets_from_task_result(task_result)
    return upload_inspected_image_assets_to_oss(inspection)


def upload_inspected_image_assets_to_oss(inspection: MinerUImageInspectionResult) -> MinerUImageUploadResult:
    if not inspection.image_assets:
        raise MinerUParseError("No image assets found in MinerU result package")

    zip_path = _download_result_zip(inspection.full_zip_url)
    try:
        uploaded_assets: list[MinerUUploadedImageAsset] = []
        with zipfile.ZipFile(zip_path) as archive:
            for asset in inspection.image_assets:
                try:
                    raw_bytes = archive.read(asset.relative_path)
                except KeyError as exc:
                    raise MinerUParseError(
                        f"MinerU result zip missing image file: {asset.relative_path}"
                    ) from exc

                with tempfile.NamedTemporaryFile(
                    suffix=Path(asset.relative_path).suffix or ".jpg",
                    delete=False,
                ) as tmp_file:
                    tmp_path = Path(tmp_file.name)
                    tmp_file.write(raw_bytes)

                try:
                    public_url = upload_file(tmp_path, _build_image_object_key(asset.relative_path))
                finally:
                    tmp_path.unlink(missing_ok=True)

                uploaded_assets.append(
                    MinerUUploadedImageAsset(
                        index=asset.index,
                        page_index=asset.page_index,
                        relative_path=asset.relative_path,
                        caption=asset.caption,
                        footnote=asset.footnote,
                        bbox=asset.bbox,
                        public_url=public_url,
                    )
                )

        return MinerUImageUploadResult(
            source=inspection.source,
            mode=inspection.mode,
            data_id=inspection.data_id,
            full_zip_url=inspection.full_zip_url,
            uploaded_assets=uploaded_assets,
        )
    finally:
        zip_path.unlink(missing_ok=True)
