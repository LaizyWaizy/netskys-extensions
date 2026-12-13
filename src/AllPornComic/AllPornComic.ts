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

const APC_DOMAIN = 'https://allporncomic.com'

export const AllPornComicInfo: SourceInfo = {
    version: '1.0.2',
    name: 'AllPornComic',
    icon: 'icon.png',
    author: 'LaizyWaizy',
    authorWebsite: 'https://github.com/LaizyWaizy',
    description: 'Extension that pulls comics from allporncomic.com',
    contentRating: ContentRating.ADULT,
    websiteBaseURL: APC_DOMAIN,
    sourceTags: [
        {
            text: '18+',
            type: BadgeColor.RED
        }
    ],
    intents: SourceIntents.MANGA_CHAPTERS | SourceIntents.HOMEPAGE_SECTIONS
}

const DEFAULT_GENRES: { id: string; label: string }[] = [
    { id: 'porncomic-genre/western', label: 'Western' },
    { id: 'porncomic-genre/3d', label: '3D' },
    { id: 'porncomic-genre/manga', label: 'Manga' },
    { id: 'porncomic-genre/webtoon', label: 'Webtoon' },
    { id: 'porncomic-genre/parody', label: 'Parody' },
    { id: 'porncomic-genre/superhero', label: 'Superhero' },
    { id: 'porncomic-genre/milf', label: 'MILF' },
    { id: 'porncomic-genre/harem', label: 'Harem' },
    { id: 'porncomic-genre/furry', label: 'Furry' },
    { id: 'porncomic-genre/bdsm', label: 'BDSM' },
    { id: 'porncomic-genre/yuri', label: 'Yuri' },
    { id: 'porncomic-genre/futanari', label: 'Futanari' },
    { id: 'porncomic-genre/interracial', label: 'Interracial' },
    { id: 'porncomic-genre/monster', label: 'Monster' }
]

export class AllPornComic implements SearchResultsProviding, MangaProviding, ChapterProviding, HomePageSectionsProviding {
    constructor(private cheerio: CheerioAPI) {}

    requestManager = App.createRequestManager({
        requestsPerSecond: 4,
        requestTimeout: 15000,
        interceptor: {
            interceptRequest: async (request: Request): Promise<Request> => {
                request.headers = {
                    ...(request.headers ?? {}),
                    'referer': `${APC_DOMAIN}/`,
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

    private parseTiles($: CheerioStatic): PartialSourceManga[] {
        const tiles: PartialSourceManga[] = []
        const seen = new Set<string>()

        $('.c-tabs-item__content, .page-item-detail, .manga__item').each((_, el) => {
            const link = $(el).find('.post-title a, .item-thumb a').first()
            const href = link.attr('href') ?? ''
            const match = href.match(/\/porncomic\/([^/?#]+)/)
            if (!match) return

            const id = match[1]
            if (seen.has(id)) return
            seen.add(id)

            const img = $(el).find('img').first()
            const rawTitle =
                $(el).find('.post-title h3 a, .post-title h5 a, .post-title a').first().text().trim() ||
                $(el).find('.item-thumb a').first().attr('title')?.trim() ||
                id.replace(/-/g, ' ')

            const title = this.decodeHtml(rawTitle)
            const image = (
                img.attr('data-src') ||
                img.attr('data-lazy-src') ||
                img.attr('src') ||
                ''
            ).trim()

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
        return `${APC_DOMAIN}/porncomic/${mangaId}/`
    }

    async getMangaDetails(mangaId: string): Promise<SourceManga> {
        const request = App.createRequest({
            url: `${APC_DOMAIN}/porncomic/${mangaId}/`,
            method: 'GET'
        })
        const response = await this.requestManager.schedule(request, 1)
        const $ = this.cheerio.load(response.data as string)

        const title = this.decodeHtml($('.post-title h1').first().text().trim() || mangaId)
        const image =
            $('.summary_image img').attr('data-src') ||
            $('.summary_image img').attr('src') ||
            ''
        const desc = this.decodeHtml($('.summary__content').text().trim() || 'No description available.')
        const author = this.decodeHtml($('.author-content a').first().text().trim() || 'Unknown')
        const artist = this.decodeHtml($('.artist-content a').first().text().trim() || author)
        const status = $('.post-status .summary-content').last().text().trim() || 'Ongoing'

        const tags: Tag[] = []
        $('.genres-content a, .tags-content a').each((_, el) => {
            const label = this.decodeHtml($(el).text().trim())
            const href = $(el).attr('href') ?? ''
            const match = href.match(/\/((?:porncomic-genre|porncomic-tag)\/[^/?#]+)/)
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
                image: image.trim(),
                status,
                author,
                artist,
                desc,
                tags: tagSections
            })
        })
    }

    async getChapters(mangaId: string): Promise<Chapter[]> {
        const request = App.createRequest({
            url: `${APC_DOMAIN}/porncomic/${mangaId}/`,
            method: 'GET'
        })
        const response = await this.requestManager.schedule(request, 1)
        const $ = this.cheerio.load(response.data as string)

        const chapters: Chapter[] = []
        const seen = new Set<string>()

        $('li.wp-manga-chapter a').each((index, el) => {
            const href = $(el).attr('href') ?? ''
            const parts = href.split('/').filter(Boolean)
            const chapterId = parts.pop() ?? ''
            if (!chapterId || seen.has(chapterId)) return
            seen.add(chapterId)

            const name = this.decodeHtml($(el).text().trim() || `Chapter ${index + 1}`)
            const numMatch = name.match(/(\d+(?:\.\d+)?)/)
            const chapNum = numMatch ? parseFloat(numMatch[1]) : index + 1

            chapters.push(
                App.createChapter({
                    id: chapterId,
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
            url: `${APC_DOMAIN}/porncomic/${mangaId}/${chapterId}/`,
            method: 'GET'
        })
        const response = await this.requestManager.schedule(request, 1)
        const $ = this.cheerio.load(response.data as string)

        const pages: string[] = []
        $('.reading-content img, .page-break img').each((_, el) => {
            const src = (
                $(el).attr('data-src') ||
                $(el).attr('data-lazy-src') ||
                $(el).attr('src') ||
                ''
            ).trim()
            if (src && !pages.includes(src)) {
                pages.push(src.startsWith('http') ? src : `https:${src}`)
            }
        })

        return App.createChapterDetails({
            id: chapterId,
            mangaId,
            pages
        })
    }

    async getSearchTags(): Promise<TagSection[]> {
        const request = App.createRequest({
            url: `${APC_DOMAIN}/home-3/`,
            method: 'GET'
        })
        const response = await this.requestManager.schedule(request, 1)
        const $ = this.cheerio.load(response.data as string)

        const genres: Tag[] = []
        const seen = new Set<string>()

        $('a[href*="/porncomic-genre/"]').each((_, el) => {
            const href = $(el).attr('href') ?? ''
            const match = href.match(/\/(porncomic-genre\/[^/?#]+)/)
            if (!match) return

            const id = match[1]
            if (seen.has(id)) return

            const label = this.decodeHtml($(el).clone().children().remove().end().text().trim())
            if (!label) return

            seen.add(id)
            genres.push(App.createTag({ id, label }))
        })

        if (genres.length === 0) {
            for (const g of DEFAULT_GENRES) {
                genres.push(App.createTag({ id: g.id, label: g.label }))
            }
        } else {
            genres.sort((a, b) => a.label.localeCompare(b.label))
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
            url = `${APC_DOMAIN}/page/${page}/?s=${searchTerm}&post_type=wp-manga`
        } else if (selectedTag) {
            url = `${APC_DOMAIN}/${selectedTag}/page/${page}/`
        } else {
            url = `${APC_DOMAIN}/home-3/page/${page}/`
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
            title: 'Latest Updates',
            containsMoreItems: true,
            type: HomeSectionType.singleRowNormal
        })
        const popularSection = App.createHomeSection({
            id: 'popular',
            title: 'Most Popular',
            containsMoreItems: true,
            type: HomeSectionType.singleRowNormal
        })

        sectionCallback(featuredSection)
        sectionCallback(latestSection)
        sectionCallback(popularSection)

        const latestReq = App.createRequest({
            url: `${APC_DOMAIN}/home-3/`,
            method: 'GET'
        })
        const popularReq = App.createRequest({
            url: `${APC_DOMAIN}/porncomic/?m_orderby=views`,
            method: 'GET'
        })

        const [latestRes, popularRes] = await Promise.all([
            this.requestManager.schedule(latestReq, 1),
            this.requestManager.schedule(popularReq, 1)
        ])

        const latestTiles = this.parseTiles(this.cheerio.load(latestRes.data as string))
        const popularTiles = this.parseTiles(this.cheerio.load(popularRes.data as string))

        featuredSection.items = popularTiles.slice(0, 6)
        sectionCallback(featuredSection)

        latestSection.items = latestTiles
        sectionCallback(latestSection)

        popularSection.items = popularTiles
        sectionCallback(popularSection)
    }

    async getViewMoreItems(homepageSectionId: string, metadata: any): Promise<PagedResults> {
        const page: number = metadata?.page ?? 1
        const url =
            homepageSectionId === 'popular'
                ? `${APC_DOMAIN}/porncomic/page/${page}/?m_orderby=views`
                : `${APC_DOMAIN}/home-3/page/${page}/`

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
