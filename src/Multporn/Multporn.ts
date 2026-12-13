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

const MP_DOMAIN = 'https://multporn.net'

export const MultpornInfo: SourceInfo = {
    version: '1.0.0',
    name: 'Multporn',
    icon: 'icon.png',
    author: 'LaizyWaizy',
    authorWebsite: 'https://github.com/LaizyWaizy',
    description: 'Extension that pulls comics from multporn.net',
    contentRating: ContentRating.ADULT,
    websiteBaseURL: MP_DOMAIN,
    sourceTags: [
        {
            text: '18+',
            type: BadgeColor.RED
        }
    ],
    intents: SourceIntents.MANGA_CHAPTERS | SourceIntents.HOMEPAGE_SECTIONS
}

const DEFAULT_CATEGORIES: { id: string; label: string }[] = [
    { id: 'comics', label: 'Porn Comics' },
    { id: 'hentai_manga', label: 'Hentai Manga' },
    { id: 'updated_comics', label: 'Updated Comics' },
    { id: 'best', label: 'Best Comics' },
    { id: 'rule_63', label: 'Rule 63' },
    { id: 'games', label: 'Games' },
    { id: 'humour', label: 'Humor' },
    { id: 'gay_porn_comics', label: 'Gay Porn Comics' }
]

export class Multporn implements SearchResultsProviding, MangaProviding, ChapterProviding, HomePageSectionsProviding {
    constructor(private cheerio: CheerioAPI) {}

    requestManager = App.createRequestManager({
        requestsPerSecond: 4,
        requestTimeout: 15000,
        interceptor: {
            interceptRequest: async (request: Request): Promise<Request> => {
                request.headers = {
                    ...(request.headers ?? {}),
                    'referer': `${MP_DOMAIN}/`,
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
        return `${MP_DOMAIN}${url.startsWith('/') ? '' : '/'}${url}`
    }

    private parseTiles($: CheerioStatic): PartialSourceManga[] {
        const tiles: PartialSourceManga[] = []
        const seen = new Set<string>()

        $('.views-row, .masonry-item, td').each((_, el) => {
            const link = $(el)
                .find('.views-field-title a, .views-field-field-com-pages a, a[href^="/comics/"], a[href^="/hentai_manga/"], a[href^="/pictures/"]')
                .first()
            const href = link.attr('href') ?? ''
            const match = href.match(/^\/((?:comics|hentai_manga|pictures|rule_63|games|humour|gay_porn_comics)\/[^/?#]+)/)
            if (!match) return

            const id = match[1]
            if (seen.has(id)) return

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
                $(el).find('.views-field-title a, strong a, h2 a, h3 a').first().text().trim() ||
                link.attr('title')?.trim() ||
                img.attr('alt')?.trim() ||
                id.split('/').pop()?.replace(/_/g, ' ') ||
                id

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
        return `${MP_DOMAIN}/${mangaId}`
    }

    async getMangaDetails(mangaId: string): Promise<SourceManga> {
        const request = App.createRequest({
            url: `${MP_DOMAIN}/${mangaId}`,
            method: 'GET'
        })
        const response = await this.requestManager.schedule(request, 1)
        const $ = this.cheerio.load(response.data as string)

        const title = this.decodeHtml($('h1#page-title, h1.title, h1').first().text().trim() || mangaId)
        const rawImage =
            $('meta[property="og:image"]').attr('content') ||
            $('.field-name-field-com-pages img, .content img').first().attr('src') ||
            ''
        const desc = this.decodeHtml(
            $('.field-name-body, meta[name="description"]').first().text().trim() ||
            $('meta[name="description"]').attr('content') ||
            'No description available.'
        )
        const author = this.decodeHtml(
            $('.field-name-field-author a, a[href^="/authors/"]').first().text().trim() || 'Unknown'
        )

        const tags: Tag[] = []
        $('a[href^="/category/"], a[href^="/section/"], a[href^="/characters/"]').each((_, el) => {
            const label = this.decodeHtml($(el).text().trim())
            const href = $(el).attr('href') ?? ''
            const id = href.replace(/^\//, '').split(/[?#]/)[0]
            if (label && id && !tags.some((t) => t.id === id)) {
                tags.push(App.createTag({ id, label }))
            }
        })

        const tagSections: TagSection[] = tags.length > 0
            ? [App.createTagSection({ id: 'categories', label: 'Categories', tags })]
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
            url: `${MP_DOMAIN}/${chapterId}`,
            method: 'GET'
        })
        const response = await this.requestManager.schedule(request, 1)
        const html = response.data as string
        const pages: string[] = []

        // 1. Primary: Extract Juicebox XML config URL used by Multporn
        const jbMatch = html.match(/juicebox\/xml\/[^"'\\\s<>]+/i)
        if (jbMatch) {
            const xmlPath = jbMatch[0].replace(/\\\//g, '/')
            const xmlReq = App.createRequest({
                url: this.normalizeUrl(xmlPath),
                method: 'GET'
            })
            const xmlRes = await this.requestManager.schedule(xmlReq, 1)
            const xml = xmlRes.data as string

            const imgRegex = /imageURL="([^"]+)"/g
            let match: RegExpExecArray | null
            while ((match = imgRegex.exec(xml)) !== null) {
                const imgUrl = this.normalizeUrl(match[1].replace(/&amp;/g, '&').trim())
                if (imgUrl && !pages.includes(imgUrl)) {
                    pages.push(imgUrl)
                }
            }
        }

        // 2. Fallback: Direct images on the page if no Juicebox gallery is present
        if (pages.length === 0) {
            const $ = this.cheerio.load(html)
            $('.jb-image img, .field-name-field-com-pages img, .content img').each((_, el) => {
                const src = (
                    $(el).attr('data-src') ||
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
        const tags: Tag[] = DEFAULT_CATEGORIES.map((c) => App.createTag({ id: c.id, label: c.label }))

        try {
            const request = App.createRequest({
                url: `${MP_DOMAIN}/updated_comics`,
                method: 'GET'
            })
            const response = await this.requestManager.schedule(request, 1)
            const $ = this.cheerio.load(response.data as string)
            const seen = new Set<string>(tags.map((t) => t.id))

            $('a[href^="/category/"], a[href^="/section/"]').each((_, el) => {
                const href = $(el).attr('href') ?? ''
                const id = href.replace(/^\//, '').split(/[?#]/)[0]
                if (!id || seen.has(id)) return

                const label = this.decodeHtml($(el).text().trim())
                if (!label) return

                seen.add(id)
                tags.push(App.createTag({ id, label }))
            })
        } catch {
            // Keep DEFAULT_CATEGORIES if tag scrape fails
        }

        return [
            App.createTagSection({
                id: 'categories',
                label: 'Categories',
                tags
            })
        ]
    }

    async getSearchResults(query: SearchRequest, metadata: any): Promise<PagedResults> {
        const page: number = metadata?.page ?? 0
        const searchTerm = encodeURIComponent(query.title ?? '')
        const selectedTag = query.includedTags?.[0]?.id

        let url: string
        if (searchTerm) {
            url = `${MP_DOMAIN}/search?views_combine=${searchTerm}&page=${page}`
        } else if (selectedTag) {
            url = page === 0
                ? `${MP_DOMAIN}/${selectedTag}`
                : `${MP_DOMAIN}/${selectedTag}?page=${page}`
        } else {
            url = page === 0
                ? `${MP_DOMAIN}/updated_comics`
                : `${MP_DOMAIN}/updated_comics?page=${page}`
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
        const updatedSection = App.createHomeSection({
            id: 'updated',
            title: 'Updated Comics',
            containsMoreItems: true,
            type: HomeSectionType.singleRowNormal
        })
        const bestSection = App.createHomeSection({
            id: 'best',
            title: 'Best Comics',
            containsMoreItems: true,
            type: HomeSectionType.singleRowNormal
        })

        sectionCallback(featuredSection)
        sectionCallback(updatedSection)
        sectionCallback(bestSection)

        const updatedReq = App.createRequest({
            url: `${MP_DOMAIN}/updated_comics`,
            method: 'GET'
        })
        const bestReq = App.createRequest({
            url: `${MP_DOMAIN}/best`,
            method: 'GET'
        })

        const [updatedRes, bestRes] = await Promise.all([
            this.requestManager.schedule(updatedReq, 1),
            this.requestManager.schedule(bestReq, 1)
        ])

        const updatedTiles = this.parseTiles(this.cheerio.load(updatedRes.data as string))
        const bestTiles = this.parseTiles(this.cheerio.load(bestRes.data as string))

        featuredSection.items = bestTiles.slice(0, 6)
        sectionCallback(featuredSection)

        updatedSection.items = updatedTiles
        sectionCallback(updatedSection)

        bestSection.items = bestTiles
        sectionCallback(bestSection)
    }

    async getViewMoreItems(homepageSectionId: string, metadata: any): Promise<PagedResults> {
        const page: number = metadata?.page ?? 0
        const basePath = homepageSectionId === 'best' ? 'best' : 'updated_comics'
        const url = page === 0
            ? `${MP_DOMAIN}/${basePath}`
            : `${MP_DOMAIN}/${basePath}?page=${page}`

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
