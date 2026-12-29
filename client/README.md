# Watershed report client

The React client draws or uploads boundaries, displays the analysis and map overlay, and manages saved reports. For setup, dataset paths, and backend requirements see the [server README](../server/README.md).

```powershell
pnpm install
pnpm dev
```

Open the URL printed by Vite. Its development proxy forwards `/api` to `http://localhost:3000`. If the server uses another address, set `WATERSHED_API_TARGET` before starting Vite.

The client uses Tailwind CSS through the Vite plugin. Leaflet and Leaflet Draw retain their own stylesheets for map controls and rendering.

The client uses a pnpm patch for Leaflet Draw 1.0.4's area formatter; without it, the rectangle preview can fail. Restart the Vite server after installing or changing the patch.

Enter an optional report name before analysis; signed-in analyses are saved under that name, or as `Report #<id>` if left blank. Anonymous analyses are stored without an owner and do not appear in account history; after signing in, use **Save report** to rerun and save the analysis to the account. Supplied names and names used when renaming must be 4–48 characters after trimming whitespace. Existing reports can be renamed in History.

Draw or upload up to three polygon boundaries, including a mixture of both. Each GeoJSON or Shapefile feature counts as one selection; a MultiPolygon feature counts as one. Use **Remove** or **Clear** to change the selection. With multiple boundaries, the server analyzes their common overlapping area and displays it on the map. Boundaries that only touch or do not all overlap are rejected. A saved report retains the resulting intersection, not the original selections.

History loads 10 reports per page using `/api/watershed/history/:page/10`. Previous/Next controls change the 1-based page; renaming preserves the page, deleting the final item on a page moves back as needed, and newly saved reports return to page 1.

Use the rename and delete icons on a history entry to manage it without opening it. Rename edits the name inline; save with Enter or the checkmark, or cancel with Escape or the cancel button. Rename errors appear below the name field. Deletion requires confirmation in a dialog; cancel or press Escape to keep the report.

The Damage Assessment panel starts on **Analysis** for boundary selection and new analyses. **History** contains saved reports. Completing an analysis or opening a saved report switches to **Result**, which is available only while results exist. Switching sections preserves the current boundary, report name and results; changing the boundary clears the result and returns to Analysis.

Use **Clear** in Result to close the result, remove its analysis overlays and return to History. When viewing a saved report, this also removes its boundary from the map and selection. Clearing a new analysis preserves its selected boundaries; the report name and saved reports are preserved in both cases.

Use **Preview / print** on the results; if signed out, a sign-in dialog opens and the preview appears after successful login. Close the preview with its button, Escape, or a click outside the report. The session is checked when opening the preview and again before printing or saving as PDF. Anonymous users can still analyze, but the normal page is hidden when printed. Its land-cover overlay and boundary are shown together on the selected base map, fitted with approximately 1rem padding. The preview includes all wards. Map tiles require an internet connection.

The map's **Map layers** panel offers **OpenStreetMap** (the default) and **Satellite** (Esri World Imagery) base maps. Switching base maps preserves the selected boundary, land-cover overlay, rivers, and hydrology stations. Both base maps require an internet connection.

Use the map search to find a place or address, then select a result to move the map. Submitted queries are sent to Esri's World Geocoding Service regardless of the base map; do not include personal information. Searches require an internet connection and are subject to Esri's service terms.

### OpenStreetMap tile usage

Follow the [OSMF Tile Usage Policy](https://operations.osmfoundation.org/policies/tiles/) when using the standard OSM base map. Tiles load directly from `https://tile.openstreetmap.org/{z}/{x}/{y}.png`, using the browser's normal User-Agent and HTTP cache. Origin-only referrers identify the site without exposing URL paths or verification-token query parameters; deployment headers must not override this with `no-referrer` or `same-origin`.

OSM attribution links to its copyright page and remains visible in the interactive map, report preview and printed report. The map panel includes **Report a map issue**. Tile requests are limited to the displayed viewport, with loading deferred until panning stops and no offscreen tile buffer. Do not add bulk downloads, offline tile archives, cache-busting or tile prefetching. The regional location component displays its map rather than loading a hidden print-only map.

OSM's public tile service is best-effort, with no SLA; use a suitable alternative or self-hosted service for heavy traffic or offline requirements. The satellite layer uses Esri's separate terms. Publish a contact address when deploying the application.

River streams are off by default and load only when **River Stream** is checked (at zoom level 5 or higher). Panning or zooming refreshes streams only while enabled. Unchecking the layer cancels pending loading and hides the streams.

After an analysis, **Building footprints** and **Ward boundaries** toggles appear in the panel; both are shown by default. Click a ward to see its area, buildings and population within the selected boundary. Close its popup with the **×** button. Buildings and population cells touching multiple wards can count in each; the ward areas in the results list describe whole wards. Opening a saved report reloads these layers from the server, showing a loading message meanwhile. Buildings render progressively to keep the page responsive. These interactive layers are temporarily hidden while the report preview opens or is displayed and return when it closes. Above 30,000 buildings or 300 wards, the layer is not drawn and the panel asks for a smaller area; a failed layer or statistic shows its error. Clearing or changing the boundary removes them. They are not included in printed reports.
Click streams to select multiple rivers; click a selected stream again or remove it from the panel to deselect it. The selection persists while panning and is cleared when the river layer is turned off. Move the distance slider or enter a whole-number distance from 10 to 1,000 metres to preview a combined buffer for all selected streams, then select **Use as boundary** to apply it. Changing the selection updates the preview at the same distance. The close button clears the selection.

## Client structure

- `src/pages`: page state and watershed workflows.
- `src/layouts`: sidebar and page layout.
- `src/components`: reusable controls, map, report results and saved reports.
- `src/api`: Axios client and typed authentication and watershed endpoints.
- `src/types`: shared report and geometry types.

Station tooltip and popup content is defined in `src/components/HydrologyStationDetails.tsx`. The map renders both boxes with JSX through React portals, keeping them in the main React tree. The Leaflet adapter in `src/utils/hydrologyStationLayer.tsx` only provides the empty containers and handles marker behavior; it does not render UI or create separate React roots.

Station details appear in a tooltip on hover and in a closable popup on click. Hover tooltips remain available while a popup is open and appear above it.

Station data arrives through an SSE connection to `/api/station/hydrology-stations/stream`, with an immediate snapshot and updates after the server refreshes DHM data. There is no client polling. A lost connection shows a warning and reconnects automatically; **Retry stations** reconnects immediately. The connection closes when the map is removed. Reports, polygon analysis and river buffers continue using `/api/watershed`.

The API client uses the existing session cookie and request-verification header; it does not use the token authentication from the reference project.

The **Flood Extent** tool requires signing in. Upload a multiband TIFF with 1-based band numbers, or separate TIFFs for the selected index; an optional GeoJSON area of interest must lie inside the imagery. Set a threshold from -1 to 1 and a nonnegative minimum-pixel count, then analyze. Sliders adjust the threshold and minimum pixels; the pixel slider covers 0–800, while the number field also accepts larger values. Flood history lists the newest reports first, ten per page; select one to reopen its saved results and available inputs. Click the result preview to enlarge it, and click outside the image to close it. The result also includes downloads and recalculation. Older reports without retained inputs cannot be recalculated. **Use as watershed boundary** combines all result polygons into one MultiPolygon and adds it to the existing selections; click **Analyze Polygon** to analyze their common overlap.

Sign in to enable the right navigation tools. Select **Flood Extent** to open its separate analysis panel; closing and reopening preserves the current form and result.

On screens up to 700px wide, and on short landscape screens up to 950px wide, the map and assessment panel stack vertically. Use the floating panel button to expand the map or reopen the assessment panel; the navigation and flood tools open as screen-sized panels. Admin tables scroll horizontally on narrow screens.

The flood panel opens on **Analysis**, which contains only the new-analysis form. **History** contains saved reports and pagination. Completing an analysis or opening a history record switches to **Results**, where previews, recalculation and downloads are available. Results navigation is available only while a report is open. Switching sections preserves form inputs and the open report. Use **Clear** to close the result and return to History without deleting the saved report.

Flood history entries have rename and delete icons. Rename edits the name inline; names must differ from the current name and contain 4–48 characters after trimming. Save with Enter or the checkmark, or cancel with Escape or the cancel button. Deleting a report requires confirmation.

**Sign in** and **Create account** open a dark authentication modal. Login uses email/password and shows remaining account attempts and retry delays from the API. Registration sends an email verification link without signing in; an existing unverified account cannot be registered again. Choose **Verify account** in either form to open an email-only verification popup and request a new link. The response is generic, and verification emails are sent only to existing unverified accounts. Verification emails share a 60-second cooldown and rate limit. The `/verify-email` page requires an explicit **Confirm email** click, displays success or errors, and offers a new link when needed; users then sign in normally. **Forgot password?** requests a code, accepts six digits (including paste), verifies them, and submits the new password with the one-time reset token. Reset tokens stay only in component memory and are cleared on close, navigation or reset. OTP resend waits 150 seconds because an unexpired request is not replaced. Reset authorization lasts five minutes; failed reset submissions require a new code. Successful resets return to sign-in and do not automatically create a session.

Auth responses identify users with their public UUID, not their internal database ID (`public_id` on login, `id` on `/api/auth/me`). Report history and details use the report UUID as `id`; analysis returns it as `report_public_id` for saved reports. Details also expose the owner's UUID as `user_public_id`. Report routes use UUIDs instead of numeric IDs.

The client retains the signed-in user's username and email in page state. Login returns both, and `/api/auth/me` restores both after reload; signed-out or expired sessions return null identity fields without requiring a login.

Click the account name in the right navigation to open account options. Select the name or **Account settings** to update your username or change your password, or select **Log out** to end the session. A successful password change signs you out on all devices and clears the current account and report state. Signed-out users can open **Sign In** from the same header.

On the admin users page, filter by one role or verification status at a time. Searching by email resets the filter to all users. Superadmins can manually verify an unverified user after confirming; this invalidates outstanding verification links.

On the admin hydrology stations page, administrators can browse paginated stations, search by exact ID or partial name, add a station by DHM ID, edit its metadata and river-bed elevation, or activate and deactivate it. Select stations across pages and searches to delete them together. Deletion requires confirmation and permanently removes database records and CSV rows. The river-bed elevation is separate from the live DHM observation.

Click your account information in the admin sidebar (expanded or collapsed) to open account settings. **Update profile** is selected by default and changes your username; **Change password** requires the current password and matching new passwords. Successful profile updates immediately update the sidebar. Password changes revoke all account sessions and return you to admin sign-in. Server validation and rate-limit errors appear in the popup and as notifications.

Dashboard, users and analysis results share a protected admin layout. Its sidebar stays mounted as the outlet changes, so `/api/user/me/admin` loads when entering the admin area or reloading, not on each internal route change. Sidebar collapse state changes do not recreate the router.

Successful user edits and verification update the table and email-search result locally. Users that no longer match the active filter are removed and counts adjusted; leaving an empty or out-of-range page navigates back. Single and bulk deletion refetch the current filtered page, falling back to the last valid page when needed, without reloading the browser. Deleting the searched user clears the search; deleting your own account still signs you out.

The admin analysis-results page lists reports and supports paginated exact owner-email search. Download each available report geometry as GeoJSON, KML, or a zipped shapefile. Open a report to see its saved analysis and boundary map, then use **Print / save PDF** after the map loads; access is checked again before printing. Close the preview using the button or by clicking outside it. Superadmins can rename reports and delete selected reports across pages; ordinary admins have read-only access and cannot see superadmin-owned reports.

The admin flood-extent page lists flood reports, supports exact owner-email search, and shows each visible report's preview and saved flood statistics. Admins can download available GeoJSON, shapefile ZIP, KML (converted from GeoJSON), and preview PNG outputs. Superadmins can rename reports or delete selected reports across pages; deletion also removes their saved files. Regular admins have read-only access and cannot see superadmin-owned reports.

Successful renames update the current table locally without refetching the list. After deletion, the client refetches the current page to backfill rows and update counts without reloading the browser. If that page is now beyond the last page, the client fetches the last valid page instead.


## River stream display:
When river streams are enabled, the client sends the visible map’s bounding box (viewport), not the drawn polygon.

1. Client sends the viewport
The map gets its current bounds and sends four coordinates in this order:
    west,       south,      east,       north
    longitude,  latitude,   longitude,  latitude
    
    for example: GET /api/watershed/river-streams?bbox=85.2,27.6,85.4,27.8

2. Server finds matching streams
The server reads its river dataset and finds stream geometries that intersect that box. 
It returns them as a GeoJSON FeatureCollection, including each stream’s geometry, ID, name, and waterway type. The returned stream geometry is not clipped to the box.

3. Client displays them
Leaflet reads the GeoJSON and draws the streams on the map. When the user moves or zooms the map, the client may request streams for the new viewport; it can also reuse cached data.


# LULC, Building footpring , population and wards
The analysis sends the actual polygon.

When you click Analyze Polygon:

The client uploads GeoJSON and zipped shapefiles for server-side parsing, then sends one geometry or an array of selected geometries and the optional report name to `/api/watershed/analyze`.
The server validates the polygon and compares it with its datasets.
It returns:
LULC: area and percentage for each land-cover class, plus a map overlay.
Buildings: number of intersecting footprints, grouped by type, plus a map layer when within the display limit.
Population: sum of values from intersecting population cells.
Wards: administrative units intersecting the polygon.
The building, population-cell, and ward calculations include features that intersect the boundary; they aren’t proportionally reduced when only part of a feature lies inside it.