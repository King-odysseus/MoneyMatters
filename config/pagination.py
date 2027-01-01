from rest_framework.pagination import PageNumberPagination


class Pagination(PageNumberPagination):
    """Screens that need a whole list ask for big pages: hundreds of small
    requests made years of entries take ten seconds to appear."""

    page_size_query_param = "page_size"
    max_page_size = 1000
