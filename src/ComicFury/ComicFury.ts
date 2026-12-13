import {
    BadgeColor,
    Chapter,
    ChapterDetails,
    ChapterProviding,
    ContentRating,
    HomePageSectionsProviding,
    HomeSection,
    HomeSectionType,
    MangaProviding,
    PagedResults,
    PartialSourceManga,
    Request,
    Response,
    SearchRequest,
    SearchResultsProviding,
    SourceInfo,
    SourceIntents,
    SourceManga,
    Tag,
    TagSection
} from '@paperback/types'

const CF_DOMAIN = 'https://comicfury.com'

export const ComicFuryInfo: SourceInfo = {
    version: '1.0.0',
    name: 'ComicFury',
    icon: 'icon.png',
    author: 'LaizyWaizy',
    authorWebsite: 'https://github.com/LaizyWaizy',
    description: 'Extension that pulls indie webcomics from comicfury.com',
    contentRating: ContentRating.ADULT,
    websiteBaseURL: CF_DOMAIN,
    sourceTags: [
        {
            text: '18+',
            type: BadgeColor.RED
        }
    ],
    intents: SourceIntents.MANGA_CHAPTERS | SourceIntents.HOMEPAGE_SECTIONS
}

const DEFAULT_TAGS: { id: string; label: string }[] = [
    { id: 'nsfw', label: 'NSFW / Adult' },
    { id: 'fantasy', label: 'Fantasy' },
    { id: 'scifi', label: 'Sci-Fi' },
    { id: 'romance', label: 'Romance' },
    { id: 'action', label: 'Action' },
    { id: 'comedy', label: 'Comedy' },
    { id: 'horror', label: 'Horror' },
    { id: 'superhero', label: 'Superhero' }
]

export class ComicFury implements SearchResultsProviding, MangaProviding, ChapterProviding, HomePageSectionsProviding {
    constructor(private cheerio: CheerioAPI) {}

    requestManager = App.createRequestManager({
        requestsPerSecond: 4,
        requestTimeout: 15000,
        interceptor: {
            interceptRequest: async (request: Request): Promise<Request> => {
                request.headers = {
                    ...(request.headers ?? {}),
                    'referer': `${CF_DOMAIN}/`,
                    'user-agent': await this.requestManager.getDefaultUserAgent()
                }
                return request
            },
            interceptResponse: async (response: Response): Promise<Response> => {
                return response
            }
        }
    })

    private normalizeUrl(url: string, base: string = CF_DOMAIN): string {
        if (!url) return ''
        if (url.startsWith('http')) return url
        if (url.startsWith('//')) return `https:${url}`
        return `${base.replace(/\/$/, '')}${url.startsWith('/') ? '' : '/'}${url}`
    }

    private parseTiles($: CheerioStatic): PartialSourceManga[] {
        const tiles: PartialSourceManga[] = []
        const seen = new Set<string>()

        $('.webcomic, .comicbox, .searchresult, tr').each((_, el) => {
            const profileLink = $(el).find('a[href*="comicprofile.php?url="]').first()
            const href = profileLink.attr('href') ?? ''
            const match = href.match(/url=([^&]+)/)
            if (!match) return

            const id = match[1].trim()
            if (!id || seen.has(id)) return

            const img = $(el).find('img').first()
            const rawImg = img.attr('data-src') || img.attr('src') || ''
            const image = this.normalizeUrl(rawImg.trim())
            if (!image) return

            seen.add(id)

            const title =
                profileLink.text().trim() ||
                $(el).find('h2, h3, .comictitle').first().text().trim() ||
                img.attr('alt')?.trim() ||
                id

            tiles.push(
                App.createPartialSourceManga({
                    mangaId: id,
                    title,
                    image
                })
            )
        })

        return tiles
    }

    getMangaShareUrl(mangaId: string): string {
        return `${CF_DOMAIN}/comicprofile.php?url=${mangaId}`
    }

    async getMangaDetails(mangaId: string): Promise<SourceManga> {
        const request = App.createRequest({
            url: `${CF_DOMAIN}/comicprofile.php?url=${mangaId}`,
            method: 'GET'
        })
        const response = await this.requestManager.schedule(request, 1)
        const $ = this.cheerio.load(response.data as string)

        const title = $('h1, .comictitle').first().text().trim() || mangaId
        const rawImage =
            $('meta[property="og:image"]').attr('content') ||
            $('.comicbanner img, .banner img, img').first().attr('src') ||
            ''
        const desc =
            $('.comicdesc, .description, meta[name="description"]').first().text().trim() ||
            $('meta[name="description"]').attr('content') ||
            'Indie webcomic hosted on ComicFury.'
        const author =
            $('a[href*="profile.php?username="]').first().text().trim() || 'Unknown'

        return App.createSourceManga({
            id: mangaId,
            mangaInfo: App.createMangaInfo({
                titles: [title],
                image: this.normalizeUrl(rawImage.trim()),
                status: 'Ongoing',
                author,
                artist: author,
                desc
            })
        })
    }

    async getChapters(mangaId: string): Promise<Chapter[]> {
        // Resolve the comic's hosted subdomain from its profile page
        const profileRes = await this.requestManager.schedule(
            App.createRequest({ url: `${CF_DOMAIN}/comicprofile.php?url=${mangaId}`, method: 'GET' }),
            1
        )
        const $p = this.cheerio.load(profileRes.data as string)
        const siteLink =
            $p('a[href*=".thecomicseries.com"], a[href*=".webcomic.ws"], a[href*=".cfw.me"]').first().attr('href') ||
            `https://${mangaId}.thecomicseries.com/`
        const baseSite = siteLink.replace(/\/+$/, '')

        const archiveRes = await this.requestManager.schedule(
            App.createRequest({ url: `${baseSite}/archive/`, method: 'GET' }),
            1
        )
        const $ = this.cheerio.load(archiveRes.data as string)

        const chapters: Chapter[] = []
        const seen = new Set<string>()

        $('a[href*="/comics/"]').each((index, el) => {
            const href = ($(el).attr('href') ?? '').trim()
            if (!href || href.endsWith('/comics/') || href.includes('#')) return

            const fullUrl = this.normalizeUrl(href, baseSite)
            if (seen.has(fullUrl)) return
            seen.add(fullUrl)

            const name = $(el).text().trim() || `Page ${index + 1}`
            const numMatch = name.match(/(\d+(?:\.\d+)?)/)
            const chapNum = numMatch ? parseFloat(numMatch[1]) : index + 1

            chapters.push(
                App.createChapter({
                    id: fullUrl,
                    name,
                    chapNum,
                    langCode: '🇬🇧'
                })
            )
        })

        return chapters
    }

    async getChapterDetails(mangaId: string, chapterId: string): Promise<ChapterDetails> {
        const request = App.createRequest({
            url: chapterId,
            method: 'GET'
        })
        const response = await this.requestManager.schedule(request, 1)
        const $ = this.cheerio.load(response.data as string)
        const baseOrigin = chapterId.match(/^https?:\/\/[^/]+/)?.[0] ?? CF_DOMAIN

        const pages: string[] = []
        $('#comicimage, #comic img, .comicimage img, .comic img').each((_, el) => {
            const src = ($(el).attr('src') ?? '').trim()
            if (src && !src.includes('banner') && !src.includes('avatar')) {
                const full = this.normalizeUrl(src, baseOrigin)
                if (!pages.includes(full)) {
                    pages.push(full)
                }
            }
        })

        return App.createChapterDetails({
            id: chapterId,
            mangaId,
            pages
        })
    }

    async getSearchTags(): Promise<TagSection[]> {
        return [
            App.createTagSection({
                id: 'tags',
                label: 'Tags',
                tags: DEFAULT_TAGS.map((t) => App.createTag({ id: t.id, label: t.label }))
            })
        ]
    }

    async getSearchResults(query: SearchRequest, metadata: any): Promise<PagedResults> {
        const page: number = metadata?.page ?? 1
        const selectedTag = query.includedTags?.[0]?.id
        const rawQuery = query.title?.trim() || selectedTag || ''
        const encoded = encodeURIComponent(rawQuery)

        const url = encoded
            ? `${CF_DOMAIN}/search.php?query=${encoded}&adult=1&page=${page}`
            : `${CF_DOMAIN}/search.php?query=&adult=1&sort=updated&page=${page}`

        const request = App.createRequest({
            url,
            method: 'GET'
        })
        const response = await this.requestManager.schedule(request, 1)
        const $ = this.cheerio.load(response.data as string)
        const tiles = this.parseTiles($)

        return App.createPagedResults({
            results: tiles,
            metadata: tiles.length > 0 ? { page: page + 1 } : undefined
        })
    }

    async getHomePageSections(sectionCallback: (section: HomeSection) => void): Promise<void> {
        const featuredSection = App.createHomeSection({
            id: 'featured',
            title: 'Featured',
            containsMoreItems: false,
            type: HomeSectionType.featured
        })
        const latestSection = App.createHomeSection({
            id: 'latest',
            title: 'Recently Updated (18+)',
            containsMoreItems: true,
            type: HomeSectionType.singleRowNormal
        })

        sectionCallback(featuredSection)
        sectionCallback(latestSection)

        const res = await this.requestManager.schedule(
            App.createRequest({
                url: `${CF_DOMAIN}/search.php?query=&adult=1&sort=updated&page=1`,
                method: 'GET'
            }),
            1
        )
        const tiles = this.parseTiles(this.cheerio.load(res.data as string))

        featuredSection.items = tiles.slice(0, 6)
        sectionCallback(featuredSection)

        latestSection.items = tiles
        sectionCallback(latestSection)
    }

    async getViewMoreItems(homepageSectionId: string, metadata: any): Promise<PagedResults> {
        return this.getSearchResults({ title: '' }, metadata)
    }
}
