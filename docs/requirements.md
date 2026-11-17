> **Original product brief (historical).** This is the first description of the project, written
> before the move to static generation. **Still true:** the intended workflow (Lightroom Classic →
> export → Obsidian markdown), the content model (photos, albums, stories) and the list of page types.
> **Superseded:** the implementation (a React single-page application, a JSON file loaded at run time),
> the grid width (about 1000 px; the grid is wider now), media variants and anything about hosting.
> Where this file disagrees with [architecture.md](architecture.md) or [ui-spec.md](ui-spec.md), those
> win.

# 📝 Requirements

# Problem Statement

Currently, I lack a fast and low-effort process for publishing my best travel photos and videos or event reports on the public internet in a format that would allow me to tell stories through photography while also serving as a publicly accessible archive of my photographs.

# Core Objective

Create a web application that enables quick photo publishing with minimal overhead while serving as an always-available internet photo archive.

# System Load

For the foreseeable future (next 5 years):

1. Average unique visitors: < 2 per day
2. Average web application requests: < 50 per day
3. Number of stored images: < 10,000
4. Number of albums: < 200
5. Number of stories: < 100

# Intended System Workflow

1. Source photos and videos are added to Adobe Lightroom Classic on a local machine, where they are processed and necessary EXIF data is added (title, description, geolocation, etc.)
2. Processed originals are exported to web-optimized format
3. Stories are edited using Obsidian with a set of specialized plugins such as *Custom Image Auto Uploader*
4. Next, there are at least two options:
   1. Exported materials are transferred to a remote server where the application is hosted. When new images are added, an indexing process is triggered that adds image data to a dynamic database (this can be simply a JSON file on which the web application interface is rendered) and generates thumbnails for the gallery.
   2. Indexing and preview generation occurs on the local machine and the updated index with thumbnails is transferred to the server
5. The SPA ReactJS application generates pages based on the JSON file with all data.

**Note**: Text descriptions contained in md files should, when possible, be taken directly by the React application from md files, not from JSON, if this is sufficiently fast and easy to implement.

# General Technical Implementation Approach

- Minimally simple backend, no databases are used; data is stored either in EXIF fields (Title, Caption, Alt, Extended Description) or in text *.md files, for example, image layout type when used in Stories can be stored there
- ReactJS is used on the frontend
- NodeJS is used on the backend when necessary
- Photos are stored directly on the same hosting where the web application runs. Total material volume initially will not exceed 5GB, with possible future migration to another server and architecture complexity for scaling

## **User Settings Storage**

All user settings are saved in Browser Local Storage.
Approximate list of settings:

- Dark/Light Theme
- Image size in timeline grid
- Visual size of album/story tiles on the album/story list page
- Display mode of photo data panel (hidden or shown) on single photo screen
- Enable/disable display of image grouping by date in timeline

# Photo Gallery Content Page Types

TL;DR;

1. *The Timeline View serves as your home page with integrated filtering capabilities*
2. *Four Core Views provide different ways to browse content:*
   * *Timeline View (chronological display with filtering)*
   * *Stories (narrative-based collections)*
   * *Events/Albums (folder-based organization)*
   * *Map View (geographical display)*
3. *Three Detail Views provide focused content:*
   * *Single Story (full story with photos and context)*
   * *Single Event/Album (all photos from an event)*
   * *Single Photo View (detailed view of individual photos)*

## 1. **Story**

A series of photos united by a common narrative with additional textual description adding authorial context. Photos in a story can be grouped into blocks with one description per block. The arrangement of text and images in a block is defined by various templates specified in a markdown file created by the author for each story (Obsidian can be used as a WYSIWYG editor for md files).
Stories are created using photos and videos uploaded to albums and typically represent a subset of photos from a specific album that form one narrative.
**URL**: *\<domain\>*/story/*\<story-name\>*

## 2. **Timeline**

One large general feed of photos in chronological order by shooting time (latest on top) with scrolling like Google Photos. Generated based on all existing photos.
**URL**: *\<domain\>*/ (shown by default)

## 3. **Search Results**

A selection of photos by selected tags (people), multiple tags can be selected. Tags and people are added using AI in photo EXIF. Visually, all selected photos are presented the same as on the timeline.
**URL**: *\<domain\>*/?q="tags:ships,ocean,sea,sunset" (preliminary example, actual structure will differ)

## 4. **Location (Map)**

Two display modes:

1. On a map using geocoordinates from EXIF
2. Automatically generated list of location albums

Initially, only the first option will be available.
**URL**: *\<domain\>*/map

## 5. **Album**

A page with photos located in one folder in the file system. A folder is displayed as an album in the public interface if a markdown document containing the album title and brief description is added to the folder.
Typically, an album contains photos related to one moment and place.
**URL**: *\<domain\>*/album/*\<album-name\>-\<album-date\>*

## 6. **Album List**

A page with a list of all albums or stories. Represents a simple grid with 3 albums per row on desktop screen. Each album is represented by a card displaying one main photo specified in the markdown file (see Markdown File Format).
**URL**: *\<domain\>*/albums/

## 7. **Single Photo**

A single photo viewing page
**URL**: *\<domain\>*/photo/*\<photo-name\>*

# Photo Array Display Options

Photo arrays in timeline, search results, story lists, and event lists are presented using Image Grid.

The image gallery is a simple masonry layout where photos fill out rows while respecting their aspect ratio.
The gallery has a fixed max width of about 1000px.
The gallery is implemented with pure CSS.

The gallery grid row height can be smoothly changed to show images in the optimal size for a viewer, also there are 3 fixed stop points:

- Small images, 3-8 images per row on desktop, 2-4 images on mobile (depending on the image orientation)
- Medium images, 2-3 images per row, 2-3 images on mobile
- Large images, 1 image per row for desktop and mobile

Switching between these 3 sizes is done using the UI control in the control panel. Smooth resizing is done using Ctrl + Mouse Wheel, and pinch-to-zoom gestures on the touchpad or touchscreen.

# Markdown File Format

The root MD file of an album contains the following data:

1. Album name
2. Date (ISO, e.g., "2024-04-26")
3. Location (text, e.g., "Aktau")
4. Brief description (text with basic formatting - bold, italic, strikethrough, hyperlink support)
5. Album main photo for display in album list mode (currently 1, in next version can specify 4 photos - 4 small photos will be displayed)
6. Album type (enum: 'story', 'event', 'place')
7. Album geo-coordinates (optional)
8. Extended text content (optional, only for stories). Consists of text with extended formatting support (headers, lists, quotes, links) and photo blocks with specified photo placement template variant

The syntax used for describing album metadata and story content is compatible with Obsidian application syntax.

```
---
title: Harbour City in the Steppe
subtitle: We decided to dedicate the second day of our trip to exploring the city and sea
date: 2023-04-09
place: Aktau
main-photos: 20230418-DSC00240
type: story
coordinates: 43.650011,51.150011
---

[[]] ![[photo-1.jpg]]
> The principle of describing image layouts is quite simple. Using standard Obsidian markup, we describe line by line the placement of images and text. Text will be inserted where empty link markup is used: two opening and closing square brackets.

![[photo-2.jpg | 30%]] [[]]
> Here, for example, image and text will be placed on the same line. Image width will be 30% of screen width. This width works well for vertical shots, as otherwise they would take up too much vertical space.

![[photo-3.jpg]] ![[photo-4.jpg]]
![[photo-5.jpg]] ![[photo-6.jpg]] [[]]
> One description can cover a group of different images. In this case, images with text can form quite intricate layouts, for example like this one with four images: two vertical and two horizontal and text in the second row.

![[photo-7.jpg]] ![[photo-8.jpg]]
[[]]
> Example of placing two images and accompanying text below the images. If width is not explicitly specified in percentages for an image, images will equally divide available space. In this case, photo-7 and photo-8 will be 50% width.

![[photo-9.jpg | 40%]] ![[photo-10.jpg | 40%]] [[]]
> You can also explicitly specify image width in percentages. Here, for example, 80% width will be occupied by two images, and the remaining 20% for explanatory text.

![[photo-11.jpg]] ![[photo-12.jpg]]
![[photo-13.jpg]] [[]]
> Three photos, two in the first row and one in the second. The photo in the second row shares space with text description. In this case, you can add a lot of text.
```

# Generated Media Variants

## **Photos**

> Updated 2026-11-16. The Lightroom export is now the *source* for the pipeline, not a file
> served to visitors, so it is exported at higher quality. Full export settings:
> [photo-export.md](photo-export.md). Generated variants: [architecture.md](architecture.md#media-spec-shared-with-the-site).

1. Source image exported from Lightroom (stays on the local machine, is not uploaded)
   * 4096px on the long side
   * JPG with quality 90
   * No file size limit
   * Filename YYYYMMDD-\<original file name\>.jpg
2. Generated variants (AVIF, plus one JPEG fallback) — see architecture.md
   * Feed thumbnails: 400px and 800px on the long side
   * Single photo view: 1600px and 2560px on the long side
   * Zoom: 4096px on the long side, loaded only when the visitor zooms in
   * JPEG fallback / social sharing image: 2048px on the long side

## **Videos**

For video playback, only original files in FullHD or 4K resolution are used. Video previews are generated separately as follows:

1. Main preview
   * Video frame from 2nd second
   * 1920px on the long side
   * JPG with quality 80 or modern compression formats (WEBP, AVIF)
   * Up to 400KB
   * YYYYMMDD-\<original file name\>-vid.jpg
2. Previews for viewing entire video on mouse hover (Hover Scrubbing)
   * 9 previews are generated per video, from frames at equal time intervals, but not less than 2 seconds, combined into one sprite
   * Sprite size 1920*1080px, consisting of 9 previews sized 640*360px
   * JPG with quality 70 or modern compression formats (WEBP, AVIF)
   * Up to 300KB
   * YYYYMMDD-\<original file name\>-sprite.jpg

# Other Requirements

* Initially provide support for multiple languages for stories and albums (localization)
* Quality panorama viewing support with convenient scrolling and zooming. Future possible support for linking photos to points on panorama, allowing visual context for photos with medium and close-up shots
* Videos should be displayed and viewed as easily and naturally as photos. Video is full-fledged content on par with photos (need to consider limited capabilities for saving meta-information in video files compared to photos)
* Excellent mobile device support (using PWA approach)
* Thoughtful and functional image viewing mode with mouse and keyboard hotkey support. For example, simple and convenient scaling, i.e., photo zoom when viewing with left mouse button and hotkey
* Light, Dark, and System-defined themes
