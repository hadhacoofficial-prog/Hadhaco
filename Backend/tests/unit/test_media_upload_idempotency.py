"""A retried admin image upload must not create a second image.

The client reuses one `client_upload_id` across retries. If the first attempt
completed and only the response was lost, the retry returns that image.
"""

from __future__ import annotations

import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

from app.core.model_registry import import_all_models

import_all_models()

from app.modules.media import router as media_router  # noqa: E402

KEY = "media:upload:admin:abc"


async def test_returns_image_recorded_for_the_key() -> None:
    image = SimpleNamespace(id=uuid.uuid4())
    redis = MagicMock()
    redis.get = AsyncMock(return_value=str(image.id))
    with patch.object(
        media_router._image_repo, "get_image", AsyncMock(return_value=image)
    ) as get_image:
        found = await media_router._find_completed_upload(MagicMock(), redis, KEY)

    assert found is image
    get_image.assert_awaited_once()
    assert get_image.await_args.args[1] == image.id


async def test_unknown_key_means_proceed_with_a_normal_upload() -> None:
    redis = MagicMock()
    redis.get = AsyncMock(return_value=None)
    assert await media_router._find_completed_upload(MagicMock(), redis, KEY) is None


async def test_redis_failure_never_blocks_the_upload() -> None:
    redis = MagicMock()
    redis.get = AsyncMock(side_effect=ConnectionError("redis down"))
    assert await media_router._find_completed_upload(MagicMock(), redis, KEY) is None


async def test_retry_with_same_id_skips_the_upload_service() -> None:
    image = SimpleNamespace(id=uuid.uuid4())
    redis = MagicMock()
    redis.get = AsyncMock(return_value=str(image.id))
    file = MagicMock()
    file.read = AsyncMock()

    with (
        patch.object(
            media_router._image_repo, "get_image", AsyncMock(return_value=image)
        ),
        patch.object(media_router._universal, "upload", AsyncMock()) as upload,
        patch.object(media_router.ImageOut, "from_image", return_value={"id": "x"}),
    ):
        await media_router.upload_universal_image(
            preset_id="product",
            file=file,
            owner_type="product",
            owner_id=uuid.uuid4(),
            skip_initial_generation=False,
            client_upload_id=uuid.uuid4(),
            db=MagicMock(),
            redis=redis,
            admin=SimpleNamespace(id=uuid.uuid4()),
        )

    upload.assert_not_awaited()
    file.read.assert_not_awaited()
