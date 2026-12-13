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
    version: '1.0.1',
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

        const title = $('.post-title h1').first().text().trim() || mangaId
        const image =
            $('.summary_image img').attr('data-src') ||
            $('.summary_image img').attr('src') ||
            ''
        const desc = $('.summary__content').text().trim() || 'No description available.'
        const author = $('.author-content a').first().text().trim() || 'Unknown'
        const artist = $('.artist-content a').first().text().trim() || author
        const status = $('.post-status .summary-content').last().text().trim() || 'Ongoing'

        const tags: Tag[] = []
        $('.genres-content a, .tags-content a').each((_, el) => {
            const label = $(el).text().trim()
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

            const name = $(el).text().trim() || `Chapter ${index + 1}`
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

            const label = $(el).clone().children().remove().end().text().trim()
            if (!label) return

            seen.add(id)
            genres.push(App.createTag({ id, label }))
        })

        genres.sort((a, b) => a.label.localeCompare(b.label))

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

        const tiles: PartialSourceManga[] = []
        const seen = new Set<string>()

        $('.c-tabs-item__content, .page-item-detail').each((_, el) => {
            const link = $(el).find('.post-title a, .item-thumb a').first()
            const href = link.attr('href') ?? ''
            const match = href.match(/\/porncomic\/([^/?#]+)/)
            if (!match) return

            const id = match[1]
            if (seen.has(id)) return
            seen.add(id)

            const img = $(el).find('img').first()
            const title =
                $(el).find('.post-title a').first().text().trim() ||
                img.attr('alt')?.trim() ||
                id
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

        return App.createPagedResults({
            results: tiles,
            metadata: tiles.length > 0 ? { page: page + 1 } : undefined
        })
    }

    async getHomePageSections(sectionCallback: (section: HomeSection) => void): Promise<void> {
        const latestSection = App.createHomeSection({
            id: 'latest',
            title: 'Latest Updates',
            containsMoreItems: true,
            type: HomeSectionType.singleRowNormal
        })
        sectionCallback(latestSection)

        const results = await this.getSearchResults({ title: '' }, { page: 1 })
        latestSection.items = results.results
        sectionCallback(latestSection)
    }

    async getViewMoreItems(homepageSectionId: string, metadata: any): Promise<PagedResults> {
        return this.getSearchResults({ title: '' }, metadata)
    }
}
