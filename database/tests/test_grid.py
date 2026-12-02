import pytest

from database.scripts.generate_grid import (
    KM_PER_MILE,
    SAN_FRANCISCO,
    distance_km,
    generate_grid,
)


def test_grid_is_repeatable_and_id_matches_written_coordinates() -> None:
    points = generate_grid(*SAN_FRANCISCO, radius_miles=50, spacing_km=5)
    assert len(points) == 805
    assert points == generate_grid(*SAN_FRANCISCO, radius_miles=50, spacing_km=5)
    assert len({point.source_id for point in points}) == len(points)
    for point in points:
        assert point.source_id == f"{point.latitude:+.6f},{point.longitude:+.6f}"
        assert point.metadata["resolution_km"] == 5
        assert distance_km(SAN_FRANCISCO, (point.latitude, point.longitude)) <= 50 * KM_PER_MILE


def test_off_center_grid_uses_same_lattice_and_clips_both_circles() -> None:
    center = (37.8483, -122.2510)
    regional_ids = {point.source_id for point in generate_grid(*SAN_FRANCISCO, 50, 5)}
    clipped = generate_grid(*center, radius_miles=15, spacing_km=5)
    assert 0 < len(clipped) < len(regional_ids)
    for point in clipped:
        assert point.source_id in regional_ids
        assert distance_km(center, (point.latitude, point.longitude)) <= 15 * KM_PER_MILE
    assert generate_grid(40, -120, 10, 5) == []


def test_grid_rejects_invalid_or_excessive_inputs() -> None:
    with pytest.raises(ValueError, match="valid latitude"):
        generate_grid(-122.4194, 37.7749, 50, 5)
    with pytest.raises(ValueError, match="at most 50"):
        generate_grid(*SAN_FRANCISCO, 51, 5)
    with pytest.raises(ValueError, match="too fine"):
        generate_grid(*SAN_FRANCISCO, 50, 0.001)
    with pytest.raises(ValueError, match="finite positive"):
        generate_grid(*SAN_FRANCISCO, 50, float("inf"))
