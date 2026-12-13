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

const HDPC_DOMAIN = 'https://hdporncomics.com'

export const HDPornComicsInfo: SourceInfo = {
    version: '1.0.1',
    name: 'HDPornComics',
    icon: 'icon.png',
    author: 'LaizyWaizy',
    authorWebsite: 'https://github.com/LaizyWaizy',
    description: 'Extension that pulls comics from hdporncomics.com',
    contentRating: ContentRating.ADULT,
    websiteBaseURL: HDPC_DOMAIN,
    sourceTags: [
        {
            text: '18+',
            type: BadgeColor.RED
        }
    ],
    intents: SourceIntents.MANGA_CHAPTERS | SourceIntents.HOMEPAGE_SECTIONS
}

const DEFAULT_CATEGORIES: { id: string; label: string }[] = [
    { id: 'tag/3d', label: '3D' },
    { id: 'tag/hentai', label: 'Hentai' },
    { id: 'tag/parody', label: 'Parody' },
    { id: 'tag/milf', label: 'MILF' },
    { id: 'tag/incest', label: 'Incest' },
    { id: 'tag/superhero', label: 'Superhero' },
    { id: 'tag/cartoon', label: 'Cartoon' },
    { id: 'tag/furry', label: 'Furry' },
    { id: 'tag/bdsm', label: 'BDSM' },
    { id: 'tag/harem', label: 'Harem' },
    { id: 'tag/futanari', label: 'Futanari' },
    { id: 'tag/lesbian', label: 'Lesbian' }
]

const HOME_ROWS: { id: string; title: string; path: string }[] = [
    { id: 'latest', title: 'Latest Comics', path: '' },
    { id: '3d', title: '3D Comics', path: 'tag/3d' },
    { id: 'hentai', title: 'Hentai', path: 'tag/hentai' },
    { id: 'parody', title: 'Parody', path: 'tag/parody' },
    { id: 'superhero', title: 'Superhero', path: 'tag/superhero' }
]

export class HDPornComics implements SearchResultsProviding, MangaProviding, ChapterProviding, HomePageSectionsProviding {
    constructor(private cheerio: CheerioAPI) {}

    requestManager = App.createRequestManager({
        requestsPerSecond: 4,
        requestTimeout: 15000,
        interceptor: {
            interceptRequest: async (request: Request): Promise<Request> => {
                request.headers = {
                    ...(request.headers ?? {}),
                    'referer': `${HDPC_DOMAIN}/`,
                    'user-agent': await this.requestManager.getDefaultUserAgent()
                }
                return request
            },
            interceptResponse: async (response: Response): Promise<Response> => {
                return response
            }
        }
    })

    private decodeHtml(text: string): string {
        return text
            .replace(/&#8217;|&#x2019;|&rsquo;/g, "'")
            .replace(/&#8216;|&#x2018;|&lsquo;/g, "'")
            .replace(/&#8220;|&#8221;|&ldquo;|&rdquo;/g, '"')
            .replace(/&#8211;|&ndash;/g, '-')
            .replace(/&#8212;|&mdash;/g, '—')
            .replace(/&amp;/g, '&')
            .replace(/&quot;/g, '"')
            .replace(/&#039;/g, "'")
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .trim()
    }

    private normalizeUrl(url: string): string {
        if (!url) return ''
        if (url.startsWith('http')) return url
        if (url.startsWith('//')) return `https:${url}`
        return `${HDPC_DOMAIN}${url.startsWith('/') ? '' : '/'}${url}`
    }

    private parseTiles($: CheerioStatic): PartialSourceManga[] {
        const tiles: PartialSourceManga[] = []
        const seen = new Set<string>()

        $('article, .post, .item, .grid-item').each((_, el) => {
            const link = $(el).find('h2 a, h3 a, .entry-title a, a').first()
            const href = link.attr('href') ?? ''
            const match = href.match(/hdporncomics\.com\/([^/?#]+)\/?$/)
            if (!match) return

            const id = match[1]
            if (
                !id ||
                seen.has(id) ||
                ['category', 'tag', 'artist', 'character', 'page', 'contact', 'dmca', 'privacy-policy'].includes(id)
            ) {
                return
            }

            const img = $(el).find('img').first()
            const rawImg =
                img.attr('data-src') ||
                img.attr('data-lazy-src') ||
                img.attr('src') ||
                ''
            const image = this.normalizeUrl(rawImg.trim())
            if (!image) return

            seen.add(id)

            const rawTitle =
                $(el).find('h2, h3, .entry-title, .title').first().text().trim() ||
                link.attr('title')?.trim() ||
                img.attr('alt')?.trim() ||
                id.replace(/-/g, ' ')

            tiles.push(
                App.createPartialSourceManga({
                    mangaId: id,
                    title: this.decodeHtml(rawTitle),
                    image
                })
            )
        })

        return tiles
    }

    getMangaShareUrl(mangaId: string): string {
        return `${HDPC_DOMAIN}/${mangaId}/`
    }

    async getMangaDetails(mangaId: string): Promise<SourceManga> {
        const request = App.createRequest({
            url: `${HDPC_DOMAIN}/${mangaId}/`,
            method: 'GET'
        })
        const response = await this.requestManager.schedule(request, 1)
        const $ = this.cheerio.load(response.data as string)

        const title = this.decodeHtml($('h1.entry-title, h1').first().text().trim() || mangaId)
        const rawImage =
            $('meta[property="og:image"]').attr('content') ||
            $('.my-gallery img, .entry-content img').first().attr('data-src') ||
            $('.my-gallery img, .entry-content img').first().attr('src') ||
            ''
        const desc = this.decodeHtml(
            $('meta[name="description"]').attr('content') ||
            $('.entry-content p').first().text().trim() ||
            'No description available.'
        )
        const author = this.decodeHtml(
            $('a[href*="/artist/"]').first().text().trim() || 'Unknown'
        )

        const tags: Tag[] = []
        $('a[href*="/tag/"], a[href*="/category/"]').each((_, el) => {
            const label = this.decodeHtml($(el).text().trim())
            const href = $(el).attr('href') ?? ''
            const match = href.match(/\/((?:tag|category)\/[^/?#]+)/)
            const id = match ? match[1] : ''
            if (label && id && !tags.some((t) => t.id === id)) {
                tags.push(App.createTag({ id, label }))
            }
        })

        const tagSections: TagSection[] = tags.length > 0
            ? [App.createTagSection({ id: 'genres', label: 'Genres', tags })]
            : []

        return App.createSourceManga({
            id: mangaId,
            mangaInfo: App.createMangaInfo({
                titles: [title],
                image: this.normalizeUrl(rawImage.trim()),
                status: 'Completed',
                author,
                artist: author,
                desc,
                tags: tagSections
            })
        })
    }

    async getChapters(mangaId: string): Promise<Chapter[]> {
        return [
            App.createChapter({
                id: mangaId,
                name: 'Full Comic',
                chapNum: 1,
                langCode: '🇬🇧'
            })
        ]
    }

    async getChapterDetails(mangaId: string, chapterId: string): Promise<ChapterDetails> {
        const request = App.createRequest({
            url: `${HDPC_DOMAIN}/${chapterId}/`,
            method: 'GET'
        })
        const response = await this.requestManager.schedule(request, 1)
        const $ = this.cheerio.load(response.data as string)
        const pages: string[] = []

        $('.my-gallery figure a, .gallery-item a, a[data-fancybox]').each((_, el) => {
            const href = ($(el).attr('href') ?? '').trim()
            if (href && /\.(jpg|jpeg|png|webp|gif)(\?.*)?$/i.test(href)) {
                const normalized = this.normalizeUrl(href)
                if (!pages.includes(normalized)) {
                    pages.push(normalized)
                }
            }
        })

        if (pages.length === 0) {
            $('.my-gallery img, .entry-content img').each((_, el) => {
                const src = (
                    $(el).attr('data-src') ||
                    $(el).attr('data-lazy-src') ||
                    $(el).attr('src') ||
                    ''
                ).trim()
                if (src && !src.includes('logo') && !src.includes('avatar')) {
                    const normalized = this.normalizeUrl(src)
                    if (!pages.includes(normalized)) {
                        pages.push(normalized)
                    }
                }
            })
        }

        return App.createChapterDetails({
            id: chapterId,
            mangaId,
            pages
        })
    }

    async getSearchTags(): Promise<TagSection[]> {
        const genres: Tag[] = DEFAULT_CATEGORIES.map((c) => App.createTag({ id: c.id, label: c.label }))

        try {
            const request = App.createRequest({
                url: `${HDPC_DOMAIN}/`,
                method: 'GET'
            })
            const response = await this.requestManager.schedule(request, 1)
            const $ = this.cheerio.load(response.data as string)
            const seen = new Set<string>(genres.map((g) => g.id))

            $('a[href*="/category/"], a[href*="/tag/"]').each((_, el) => {
                const href = $(el).attr('href') ?? ''
                const match = href.match(/\/((?:category|tag)\/[^/?#]+)/)
                if (!match) return

                const id = match[1]
                if (seen.has(id)) return

                const label = this.decodeHtml($(el).text().trim())
                if (!label) return

                seen.add(id)
                genres.push(App.createTag({ id, label }))
            })
        } catch {
            // Keep DEFAULT_CATEGORIES if tag scrape fails
        }

        return [
            App.createTagSection({
                id: 'genres',
                label: 'Genres',
                tags: genres
            })
        ]
    }

    async getSearchResults(query: SearchRequest, metadata: any): Promise<PagedResults> {
        const page: number = metadata?.page ?? 1
        const searchTerm = encodeURIComponent(query.title ?? '')
        const selectedTag = query.includedTags?.[0]?.id

        let url: string
        if (searchTerm) {
            url = page === 1
                ? `${HDPC_DOMAIN}/?s=${searchTerm}`
                : `${HDPC_DOMAIN}/page/${page}/?s=${searchTerm}`
        } else if (selectedTag) {
            url = page === 1
                ? `${HDPC_DOMAIN}/${selectedTag}/`
                : `${HDPC_DOMAIN}/${selectedTag}/page/${page}/`
        } else {
            url = page === 1
                ? `${HDPC_DOMAIN}/`
                : `${HDPC_DOMAIN}/page/${page}/`
        }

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
        sectionCallback(featuredSection)

        const sections = HOME_ROWS.map((row) => {
            const section = App.createHomeSection({
                id: row.id,
                title: row.title,
                containsMoreItems: true,
                type: HomeSectionType.singleRowNormal
            })
            sectionCallback(section)
            return { row, section }
        })

        const responses = await Promise.all(
            sections.map(({ row }) => {
                const url = row.path ? `${HDPC_DOMAIN}/${row.path}/` : `${HDPC_DOMAIN}/`
                return this.requestManager.schedule(
                    App.createRequest({ url, method: 'GET' }),
                    1
                )
            })
        )

        responses.forEach((res, idx) => {
            const tiles = this.parseTiles(this.cheerio.load(res.data as string))
            if (idx === 0) {
                featuredSection.items = tiles.slice(0, 6)
                sectionCallback(featuredSection)
            }
            sections[idx].section.items = tiles
            sectionCallback(sections[idx].section)
        })
    }

    async getViewMoreItems(homepageSectionId: string, metadata: any): Promise<PagedResults> {
        const page: number = metadata?.page ?? 1
        const row = HOME_ROWS.find((r) => r.id === homepageSectionId)
        const basePath = row?.path ? `${HDPC_DOMAIN}/${row.path}` : HDPC_DOMAIN
        const url = page === 1 ? `${basePath}/` : `${basePath}/page/${page}/`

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
} {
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

const HDPC_DOMAIN = 'https://hdporncomics.com'

export const HDPornComicsInfo: SourceInfo = {
    version: '1.0.0',
    name: 'HDPornComics',
    icon: 'icon.png',
    author: 'LaizyWaizy',
    authorWebsite: 'https://github.com/LaizyWaizy',
    description: 'Extension that pulls comics from hdporncomics.com',
    contentRating: ContentRating.ADULT,
    websiteBaseURL: HDPC_DOMAIN,
    sourceTags: [
        {
            text: '18+',
            type: BadgeColor.RED
        }
    ],
    intents: SourceIntents.MANGA_CHAPTERS | SourceIntents.HOMEPAGE_SECTIONS
}

const DEFAULT_CATEGORIES: { id: string; label: string }[] = [
    { id: 'tag/3d', label: '3D' },
    { id: 'tag/hentai', label: 'Hentai' },
    { id: 'tag/parody', label: 'Parody' },
    { id: 'tag/milf', label: 'MILF' },
    { id: 'tag/incest', label: 'Incest' },
    { id: 'tag/superhero', label: 'Superhero' },
    { id: 'tag/cartoon', label: 'Cartoon' },
    { id: 'tag/furry', label: 'Furry' },
    { id: 'tag/bdsm', label: 'BDSM' },
    { id: 'tag/harem', label: 'Harem' },
    { id: 'tag/futanari', label: 'Futanari' },
    { id: 'tag/lesbian', label: 'Lesbian' }
]

export class HDPornComics implements SearchResultsProviding, MangaProviding, ChapterProviding, HomePageSectionsProviding {
    constructor(private cheerio: CheerioAPI) {}

    requestManager = App.createRequestManager({
        requestsPerSecond: 4,
        requestTimeout: 15000,
        interceptor: {
            interceptRequest: async (request: Request): Promise<Request> => {
                request.headers = {
                    ...(request.headers ?? {}),
                    'referer': `${HDPC_DOMAIN}/`,
                    'user-agent': await this.requestManager.getDefaultUserAgent()
                }
                return request
            },
            interceptResponse: async (response: Response): Promise<Response> => {
                return response
            }
        }
    })

    private decodeHtml(text: string): string {
        return text
            .replace(/&#8217;|&#x2019;|&rsquo;/g, "'")
            .replace(/&#8216;|&#x2018;|&lsquo;/g, "'")
            .replace(/&#8220;|&#8221;|&ldquo;|&rdquo;/g, '"')
            .replace(/&#8211;|&ndash;/g, '-')
            .replace(/&#8212;|&mdash;/g, '—')
            .replace(/&amp;/g, '&')
            .replace(/&quot;/g, '"')
            .replace(/&#039;/g, "'")
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .trim()
    }

    private normalizeUrl(url: string): string {
        if (!url) return ''
        if (url.startsWith('http')) return url
        if (url.startsWith('//')) return `https:${url}`
        return `${HDPC_DOMAIN}${url.startsWith('/') ? '' : '/'}${url}`
    }

    private parseTiles($: CheerioStatic): PartialSourceManga[] {
        const tiles: PartialSourceManga[] = []
        const seen = new Set<string>()

        $('article, .post, .item, .grid-item').each((_, el) => {
            const link = $(el).find('h2 a, h3 a, .entry-title a, a').first()
            const href = link.attr('href') ?? ''
            const match = href.match(/hdporncomics\.com\/([^/?#]+)\/?$/)
            if (!match) return

            const id = match[1]
            if (
                !id ||
                seen.has(id) ||
                ['category', 'tag', 'artist', 'character', 'page', 'contact', 'dmca', 'privacy-policy'].includes(id)
            ) {
                return
            }

            const img = $(el).find('img').first()
            const rawImg =
                img.attr('data-src') ||
                img.attr('data-lazy-src') ||
                img.attr('src') ||
                ''
            const image = this.normalizeUrl(rawImg.trim())
            if (!image) return

            seen.add(id)

            const rawTitle =
                $(el).find('h2, h3, .entry-title, .title').first().text().trim() ||
                link.attr('title')?.trim() ||
                img.attr('alt')?.trim() ||
                id.replace(/-/g, ' ')

            tiles.push(
                App.createPartialSourceManga({
                    mangaId: id,
                    title: this.decodeHtml(rawTitle),
                    image
                })
            )
        })

        return tiles
    }

    getMangaShareUrl(mangaId: string): string {
        return `${HDPC_DOMAIN}/${mangaId}/`
    }

    async getMangaDetails(mangaId: string): Promise<SourceManga> {
        const request = App.createRequest({
            url: `${HDPC_DOMAIN}/${mangaId}/`,
            method: 'GET'
        })
        const response = await this.requestManager.schedule(request, 1)
        const $ = this.cheerio.load(response.data as string)

        const title = this.decodeHtml($('h1.entry-title, h1').first().text().trim() || mangaId)
        const rawImage =
            $('meta[property="og:image"]').attr('content') ||
            $('.my-gallery img, .entry-content img').first().attr('data-src') ||
            $('.my-gallery img, .entry-content img').first().attr('src') ||
            ''
        const desc = this.decodeHtml(
            $('meta[name="description"]').attr('content') ||
            $('.entry-content p').first().text().trim() ||
            'No description available.'
        )
        const author = this.decodeHtml(
            $('a[href*="/artist/"]').first().text().trim() || 'Unknown'
        )

        const tags: Tag[] = []
        $('a[href*="/tag/"], a[href*="/category/"]').each((_, el) => {
            const label = this.decodeHtml($(el).text().trim())
            const href = $(el).attr('href') ?? ''
            const match = href.match(/\/((?:tag|category)\/[^/?#]+)/)
            const id = match ? match[1] : ''
            if (label && id && !tags.some((t) => t.id === id)) {
                tags.push(App.createTag({ id, label }))
            }
        })

        const tagSections: TagSection[] = tags.length > 0
            ? [App.createTagSection({ id: 'genres', label: 'Genres', tags })]
            : []

        return App.createSourceManga({
            id: mangaId,
            mangaInfo: App.createMangaInfo({
                titles: [title],
                image: this.normalizeUrl(rawImage.trim()),
                status: 'Completed',
                author,
                artist: author,
                desc,
                tags: tagSections
            })
        })
    }

    async getChapters(mangaId: string): Promise<Chapter[]> {
        return [
            App.createChapter({
                id: mangaId,
                name: 'Full Comic',
                chapNum: 1,
                langCode: '🇬🇧'
            })
        ]
    }

    async getChapterDetails(mangaId: string, chapterId: string): Promise<ChapterDetails> {
        const request = App.createRequest({
            url: `${HDPC_DOMAIN}/${chapterId}/`,
            method: 'GET'
        })
        const response = await this.requestManager.schedule(request, 1)
        const $ = this.cheerio.load(response.data as string)
        const pages: string[] = []

        // 1. Primary: Full-resolution gallery links
        $('.my-gallery figure a, .gallery-item a, a[data-fancybox]').each((_, el) => {
            const href = ($(el).attr('href') ?? '').trim()
            if (href && /\.(jpg|jpeg|png|webp|gif)(\?.*)?$/i.test(href)) {
                const normalized = this.normalizeUrl(href)
                if (!pages.includes(normalized)) {
                    pages.push(normalized)
                }
            }
        })

        // 2. Fallback: Direct images inside the post content
        if (pages.length === 0) {
            $('.my-gallery img, .entry-content img').each((_, el) => {
                const src = (
                    $(el).attr('data-src') ||
                    $(el).attr('data-lazy-src') ||
                    $(el).attr('src') ||
                    ''
                ).trim()
                if (src && !src.includes('logo') && !src.includes('avatar')) {
                    const normalized = this.normalizeUrl(src)
                    if (!pages.includes(normalized)) {
                        pages.push(normalized)
                    }
                }
            })
        }

        return App.createChapterDetails({
            id: chapterId,
            mangaId,
            pages
        })
    }

    async getSearchTags(): Promise<TagSection[]> {
        const genres: Tag[] = DEFAULT_CATEGORIES.map((c) => App.createTag({ id: c.id, label: c.label }))

        try {
            const request = App.createRequest({
                url: `${HDPC_DOMAIN}/`,
                method: 'GET'
            })
            const response = await this.requestManager.schedule(request, 1)
            const $ = this.cheerio.load(response.data as string)
            const seen = new Set<string>(genres.map((g) => g.id))

            $('a[href*="/category/"], a[href*="/tag/"]').each((_, el) => {
                const href = $(el).attr('href') ?? ''
                const match = href.match(/\/((?:category|tag)\/[^/?#]+)/)
                if (!match) return

                const id = match[1]
                if (seen.has(id)) return

                const label = this.decodeHtml($(el).text().trim())
                if (!label) return

                seen.add(id)
                genres.push(App.createTag({ id, label }))
            })
        } catch {
            // Keep DEFAULT_CATEGORIES if tag scrape fails
        }

        return [
            App.createTagSection({
                id: 'genres',
                label: 'Genres',
                tags: genres
            })
        ]
    }

    async getSearchResults(query: SearchRequest, metadata: any): Promise<PagedResults> {
        const page: number = metadata?.page ?? 1
        const searchTerm = encodeURIComponent(query.title ?? '')
        const selectedTag = query.includedTags?.[0]?.id

        let url: string
        if (searchTerm) {
            url = page === 1
                ? `${HDPC_DOMAIN}/?s=${searchTerm}`
                : `${HDPC_DOMAIN}/page/${page}/?s=${searchTerm}`
        } else if (selectedTag) {
            url = page === 1
                ? `${HDPC_DOMAIN}/${selectedTag}/`
                : `${HDPC_DOMAIN}/${selectedTag}/page/${page}/`
        } else {
            url = page === 1
                ? `${HDPC_DOMAIN}/`
                : `${HDPC_DOMAIN}/page/${page}/`
        }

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
            title: 'Latest Comics',
            containsMoreItems: true,
            type: HomeSectionType.singleRowNormal
        })

        sectionCallback(featuredSection)
        sectionCallback(latestSection)

        const latestReq = App.createRequest({
            url: `${HDPC_DOMAIN}/`,
            method: 'GET'
        })
        const latestRes = await this.requestManager.schedule(latestReq, 1)
        const latestTiles = this.parseTiles(this.cheerio.load(latestRes.data as string))

        featuredSection.items = latestTiles.slice(0, 6)
        sectionCallback(featuredSection)

        latestSection.items = latestTiles
        sectionCallback(latestSection)
    }

    async getViewMoreItems(homepageSectionId: string, metadata: any): Promise<PagedResults> {
        const page: number = metadata?.page ?? 1
        const url = page === 1
            ? `${HDPC_DOMAIN}/`
            : `${HDPC_DOMAIN}/page/${page}/`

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
}
