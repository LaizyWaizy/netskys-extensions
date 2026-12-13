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

const EM_DOMAIN = 'https://comics.8muses.com'

export const EightMusesInfo: SourceInfo = {
    version: '1.0.0',
    name: '8muses',
    icon: 'icon.png',
    author: 'LaizyWaizy',
    authorWebsite: 'https://github.com/LaizyWaizy',
    description: 'Extension that pulls comics from comics.8muses.com',
    contentRating: ContentRating.ADULT,
    websiteBaseURL: EM_DOMAIN,
    sourceTags: [
        {
            text: '18+',
            type: BadgeColor.RED
        }
    ],
    intents:
        SourceIntents.MANGA_CHAPTERS |
        SourceIntents.HOMEPAGE_SECTIONS |
        SourceIntents.CLOUDFLARE_BYPASS_REQUIRED
}

const DEFAULT_CATEGORIES: { id: string; label: string }[] = [
    { id: 'comics/album/Fakku-Comics', label: 'Fakku Comics' },
    { id: 'comics/album/MilfToon-Comics', label: 'MilfToon' },
    { id: 'comics/album/Jab-Comics', label: 'Jab Comics' },
    { id: 'comics/album/Affect3D-Comics', label: 'Affect3D' },
    { id: 'comics/album/Various-Authors', label: 'Various Authors' },
    { id: 'comics/album/Hentai-and-Manga-English', label: 'Hentai & Manga' },
    { id: 'comics/album/Western-Comics', label: 'Western Comics' },
    { id: 'comics/album/3D-Comics', label: '3D Comics' }
]

export class EightMuses implements SearchResultsProviding, MangaProviding, ChapterProviding, HomePageSectionsProviding {
    constructor(private cheerio: CheerioAPI) {}

    requestManager = App.createRequestManager({
        requestsPerSecond: 3,
        requestTimeout: 15000,
        interceptor: {
            interceptRequest: async (request: Request): Promise<Request> => {
                request.headers = {
                    ...(request.headers ?? {}),
                    'referer': `${EM_DOMAIN}/`,
                    'user-agent': await this.requestManager.getDefaultUserAgent()
                }
                return request
            },
            interceptResponse: async (response: Response): Promise<Response> => {
                return response
            }
        }
    })

    async getCloudflareBypassRequestAsync(): Promise<Request> {
        return App.createRequest({
            url: `${EM_DOMAIN}/comics`,
            method: 'GET',
            headers: {
                'referer': `${EM_DOMAIN}/`,
                'user-agent': await this.requestManager.getDefaultUserAgent()
            }
        })
    }

    private normalizeUrl(url: string): string {
        if (!url) return ''
        if (url.startsWith('http')) return url
        if (url.startsWith('//')) return `https:${url}`
        return `${EM_DOMAIN}${url.startsWith('/') ? '' : '/'}${url}`
    }

    private parseTiles($: CheerioStatic): PartialSourceManga[] {
        const tiles: PartialSourceManga[] = []
        const seen = new Set<string>()

        $('a.c-tile, .gallery a').each((_, el) => {
            const href = ($(el).attr('href') ?? '').trim()
            if (!href.includes('/comics/album/')) return

            const id = href.replace(/^https?:\/\/[^/]+/, '').replace(/^\//, '').split(/[?#]/)[0]
            if (!id || seen.has(id)) return

            const img = $(el).find('img').first()
            const rawImg =
                img.attr('data-src') ||
                img.attr('src') ||
                ''
            const image = this.normalizeUrl(rawImg.trim())
            if (!image) return

            seen.add(id)

            const title =
                $(el).find('.title-text, .tile-title').first().text().trim() ||
                $(el).attr('title')?.trim() ||
                img.attr('alt')?.trim() ||
                id.split('/').pop()?.replace(/-/g, ' ') ||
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
        return `${EM_DOMAIN}/${mangaId}`
    }

    async getMangaDetails(mangaId: string): Promise<SourceManga> {
        const request = App.createRequest({
            url: `${EM_DOMAIN}/${mangaId}`,
            method: 'GET'
        })
        const response = await this.requestManager.schedule(request, 1)
        const $ = this.cheerio.load(response.data as string)

        const title =
            $('.top-menu-breadcrumb li').last().text().trim() ||
            $('h1').first().text().trim() ||
            mangaId.split('/').pop()?.replace(/-/g, ' ') ||
            mangaId

        const rawImage =
            $('meta[property="og:image"]').attr('content') ||
            $('a.c-tile img').first().attr('data-src') ||
            $('a.c-tile img').first().attr('src') ||
            ''

        const desc =
            $('meta[name="description"]').attr('content')?.trim() ||
            'Comic album on 8muses.'

        return App.createSourceManga({
            id: mangaId,
            mangaInfo: App.createMangaInfo({
                titles: [title],
                image: this.normalizeUrl(rawImage.trim()),
                status: 'Ongoing',
                author: mangaId.split('/')[2]?.replace(/-/g, ' ') || '8muses',
                artist: '8muses',
                desc
            })
        })
    }

    async getChapters(mangaId: string): Promise<Chapter[]> {
        const request = App.createRequest({
            url: `${EM_DOMAIN}/${mangaId}`,
            method: 'GET'
        })
        const response = await this.requestManager.schedule(request, 1)
        const $ = this.cheerio.load(response.data as string)

        const chapters: Chapter[] = []
        const seen = new Set<string>()

        // Check if this album contains sub-albums (issues/chapters)
        $('a.c-tile').each((index, el) => {
            const href = ($(el).attr('href') ?? '').trim()
            if (!href.includes('/comics/album/')) return

            const id = href.replace(/^https?:\/\/[^/]+/, '').replace(/^\//, '').split(/[?#]/)[0]
            if (!id || id === mangaId || seen.has(id)) return
            seen.add(id)

            const name =
                $(el).find('.title-text, .tile-title').first().text().trim() ||
                $(el).attr('title')?.trim() ||
                `Issue ${index + 1}`

            const numMatch = name.match(/(\d+(?:\.\d+)?)/)
            const chapNum = numMatch ? parseFloat(numMatch[1]) : index + 1

            chapters.push(
                App.createChapter({
                    id,
                    name,
                    chapNum,
                    langCode: '🇬🇧'
                })
            )
        })

        // If no sub-albums, this album itself is a single readable issue
        if (chapters.length === 0) {
            chapters.push(
                App.createChapter({
                    id: mangaId,
                    name: 'Full Issue',
                    chapNum: 1,
                    langCode: '🇬🇧'
                })
            )
        }

        return chapters
    }

    async getChapterDetails(mangaId: string, chapterId: string): Promise<ChapterDetails> {
        const request = App.createRequest({
            url: `${EM_DOMAIN}/${chapterId}`,
            method: 'GET'
        })
        const response = await this.requestManager.schedule(request, 1)
        const $ = this.cheerio.load(response.data as string)

        const pages: string[] = []
        $('a.c-tile img, .image img').each((_, el) => {
            const src = (
                $(el).attr('data-src') ||
                $(el).attr('src') ||
                ''
            ).trim()
            if (!src) return
            // Convert thumbnail path (/image/th/) to full-size (/image/fl/)
            const fullSrc = this.normalizeUrl(src.replace('/image/th/', '/image/fl/'))
            if (!pages.includes(fullSrc)) {
                pages.push(fullSrc)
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
                id: 'categories',
                label: 'Collections',
                tags: DEFAULT_CATEGORIES.map((c) => App.createTag({ id: c.id, label: c.label }))
            })
        ]
    }

    async getSearchResults(query: SearchRequest, metadata: any): Promise<PagedResults> {
        const page: number = metadata?.page ?? 1
        const searchTerm = encodeURIComponent(query.title ?? '')
        const selectedTag = query.includedTags?.[0]?.id

        let url: string
        if (searchTerm) {
            url = `${EM_DOMAIN}/search?q=${searchTerm}&page=${page}`
        } else if (selectedTag) {
            url = page === 1
                ? `${EM_DOMAIN}/${selectedTag}`
                : `${EM_DOMAIN}/${selectedTag}/${page}`
        } else {
            url = page === 1
                ? `${EM_DOMAIN}/comics`
                : `${EM_DOMAIN}/comics/${page}`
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

        const res = await this.requestManager.schedule(
            App.createRequest({ url: `${EM_DOMAIN}/comics`, method: 'GET' }),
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
