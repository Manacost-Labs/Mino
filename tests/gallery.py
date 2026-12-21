"""Offline gallery smoke test. Run after npm run build:all with Playwright and Chrome."""
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def verify(page, touch):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto((Path(__file__).resolve().parents[1] / "dist/index.html").as_uri())
    buttons = page.get_by_role("button")
    expect(buttons).to_have_count(31)
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    tooltip = page.locator("#manacost-board-card-preview")
    if not touch:
        page.keyboard.press("Tab")
        expect(buttons.first).to_be_focused()
        expect(tooltip).to_be_visible()
        page.keyboard.press("Escape")
        expect(tooltip).to_have_count(0)
    for i in range(buttons.count()):
        button = buttons.nth(i)
        if touch:
            button.tap()
        else:
            button.hover()
        expect(button).to_have_attribute("aria-expanded", "true")
        expect(tooltip).to_be_visible()
        image = tooltip.locator("img")
        image.evaluate("img => img.decode()")
        assert image.get_attribute("alt").startswith(button.get_attribute("aria-label").split(", атака")[0])
        box = tooltip.bounding_box()
        for axis, side in (("x", "width"), ("y", "height")):
            assert -1 <= box[axis] and box[axis] + box[side] <= page.viewport_size[side] + 1, (i, box)
        if touch:
            button.tap()
            expect(tooltip).to_have_count(0)
    if not touch:
        page.emulate_media(reduced_motion="no-preference")
        for idx in (1, 2, 3):
            buttons.nth(idx).hover()
        expect(buttons.nth(3)).to_have_attribute("aria-expanded", "true")
        expect(page.get_by_role("tooltip")).to_have_count(1)
        page.keyboard.press("Escape")
        expect(page.locator(".manacost-board-card-preview")).to_have_count(0)
    assert not errors, errors
    print(page.viewport_size, "31 previews passed")


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome", headless=True)
    for width, height, touch in [(1280, 800, False), (390, 844, True)]:
        page = browser.new_page(viewport={"width": width, "height": height}, has_touch=touch,
                                is_mobile=touch, reduced_motion="reduce", offline=True)
        verify(page, touch)
        page.close()
    browser.close()
