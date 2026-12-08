'use strict';

/* global HistogramBrowser, CourseFeedback, BootstrapDialog, showBootstrapDialogWithModelessButton, firebase, gtag, currentSemester, RoleManager */

// eslint-disable-next-line no-unused-vars
var CourseButtonList = (function () {
    function CourseButtonList(element, options) {
        this.element = element;
        this.courseManager = options.courseManager;
        this.colorGenerator = options.colorGenerator;
        this.readonly = options.readonly;
        this.onHoverIn = options.onHoverIn;
        this.onHoverOut = options.onHoverOut;
        this.onEnableCourse = options.onEnableCourse;
        this.onDisableCourse = options.onDisableCourse;
        this.onReorder = options.onReorder;
        this.onToggleAvailableSlots = options.onToggleAvailableSlots;
        this.onAvailableSlotsHoverIn = options.onAvailableSlotsHoverIn;
        this.onAvailableSlotsHoverOut = options.onAvailableSlotsHoverOut;

        var that = this;

        that.sortableInitialized = false;
        that.availableSlotsActive = false;

        if (that.readonly) {
            that.element.addClass('course-button-list-readonly');
        }

        // Create "Show Available Slots" toggle button above course badges
        var availableSlotsLabel = 'הצג חלונות פנויים';
        var slotsSpanAbsolute = $('<div class="content-wrapper"></div>').html(
            $('<span class="content-absolute"></span>').text(availableSlotsLabel)
        );
        var slotsSpanBoldHidden = $('<span class="content-bold-hidden"></span>').text(availableSlotsLabel);

        that.availableSlotsContainer = $('<ul class="available-slots-button-container list-group"></ul>');
        that.availableSlotsButton = $('<li class="list-group-item course-button-list-item available-slots-button-item"></li>');
        that.availableSlotsButton
            .click(function () {
                var newActive = !that.availableSlotsActive;
                that.setAvailableSlotsActive(newActive);
                if (that.onToggleAvailableSlots) {
                    that.onToggleAvailableSlots(newActive);
                }
            })
            .hover(function () {
                $(this).addClass('course-button-list-item-hovered');
                if (that.onAvailableSlotsHoverIn) {
                    that.onAvailableSlotsHoverIn();
                }
            }, function () {
                $(this).removeClass('course-button-list-item-hovered');
                if (that.onAvailableSlotsHoverOut) {
                    that.onAvailableSlotsHoverOut();
                }
            })
            .append(slotsSpanAbsolute, slotsSpanBoldHidden);
        that.availableSlotsContainer.append(that.availableSlotsButton);
        that.element.append(that.availableSlotsContainer);

        // Create a wrapper container inside the element for the badges
        that.badgeContainer = $('<ul class="course-button-list-badge-container list-group"></ul>');
        that.element.append(that.badgeContainer);

        // Create delete area for drag-to-delete functionality (only if not readonly)
        if (!that.readonly) {
            that.deleteArea = $('<div class="course-button-list-delete-area">' +
                '<i class="fas fa-trash-alt"></i>' +
                '</div>');
            that.deleteArea.hide();
            that.element.append(that.deleteArea);
        }

        that.infoDialogs = [];
        that.courseStudentCounts = {};
        that.courseFriendCounts = {};
    }

    function getFriendCountTooltipText(count, names) {
        var namesSuffix = '';
        if (names && names.length > 0) {
            if (names.length <= 3) {
                namesSuffix = ': ' + names.join(', ');
            } else {
                namesSuffix = ': ' + names.slice(0, 3).join(', ') + ' ועוד ' + (names.length - 3);
            }
        }
        if (!count || count <= 0) {
            return 'אין חברים הלוקחים קורס זה';
        }
        if (count === 1) {
            return 'חבר אחד לוקח קורס זה' + namesSuffix + ' (לחץ להצגת הרשימה)';
        }
        return count + ' חברים לוקחים קורס זה' + namesSuffix + ' (לחץ להצגת הרשימה)';
    }

    function getStudentCountTooltipText(count) {
        if (!count || count <= 0) {
            return 'אין סטודנטים נוספים שלוקחים קורס זה בסמסטר הנוכחי';
        }
        if (count === 1) {
            return 'סטודנט נוסף אחד לוקח קורס זה בסמסטר הנוכחי';
        }
        return count + ' סטודנטים נוספים לוקחים קורס זה בסמסטר הנוכחי';
    }

    function makeWhatsappGroupLinkContent(data) {
        var result = $('<div>');

        var linksFound = 0;

        var whatsappLinks = [];
        var whatsappLinkKeys = [
            'whatsappGroupLink',
            'whatsappGroupLink2',
            'whatsappGroupLink3'
        ];

        whatsappLinkKeys.forEach(function (whatsappLinkKey) {
            var url = data[whatsappLinkKey];
            if (url && url.match(/^https:\/\/chat\.whatsapp\.com\//)) {
                whatsappLinks.push(url);
                linksFound++;
            }
        });

        whatsappLinks.forEach(function (url, i) {
            var linkText = 'קבוצת וואטסאפ';
            if (i > 0) {
                linkText += ' ' + (i + 1);
            }

            result.append($('<div>', {
                html: $('<a>', {
                    href: url,
                    target: '_blank',
                    rel: 'noopener',
                    onclick: 'gtag(\'event\', \'info-click-group-link-whatsapp\')',
                    text: linkText
                })
            }));
        });

        var url = data.telegramGroupLink;
        if (url && url.match(/^https:\/\/t\.me\/.+/)) {
            linksFound++;
            result.append($('<div>', {
                html: $('<a>', {
                    href: url,
                    target: '_blank',
                    rel: 'noopener',
                    onclick: 'gtag(\'event\', \'info-click-group-link-telegram\')',
                    text: 'קבוצת טלגרם'
                })
            }));
        }

        url = data.discordServerLink;
        if (url && url.match(/^https:\/\/(discord\.gg|discord\.com\/invite)\/.+/)) {
            linksFound++;
            result.append($('<div>', {
                html: $('<a>', {
                    href: url,
                    target: '_blank',
                    rel: 'noopener',
                    onclick: 'gtag(\'event\', \'info-click-group-link-discord\')',
                    text: 'שרת דיסקורד'
                })
            }));
        }

        if (linksFound > 1) {
            result.prepend('<div>באפשרותכם להצטרף לקבוצות בעזרת הלינקים הבאים:</div>');
        } else if (linksFound > 0) {
            result.prepend('<div>באפשרותכם להצטרף לקבוצה בעזרת הלינק הבא:</div>');
        } else {
            result.text('לא קיימים קישורי הצטרפות לקבוצת וואטסאפ/טלגרם/דיסקורד עבור קורס זה. אם יש ברשותכם קישור עדכני, אנא לחצו על כפתור העדכון והזינו אותו.');
        }

        return result;
    }

    function makeWhatsappGroupLinkForm(data) {
        var result = $('<form>', {
            html: [
                $('<input>', {
                    type: 'text',
                    value: data.whatsappGroupLink || '',
                    class: 'form-control mt-2 whatsapp-group-link',
                    placeholder: 'https://chat.whatsapp.com/...',
                    style: 'direction: ltr;',
                    pattern: 'https://chat\\.whatsapp\\.com/.+'
                }),
                $('<input>', {
                    type: 'text',
                    value: data.whatsappGroupLink2 || '',
                    class: 'form-control mt-2 whatsapp-group-link2',
                    placeholder: 'https://chat.whatsapp.com/...',
                    style: 'direction: ltr;',
                    pattern: 'https://chat\\.whatsapp\\.com/.+'
                }),
                $('<input>', {
                    type: 'text',
                    value: data.whatsappGroupLink3 || '',
                    class: 'form-control mt-2 whatsapp-group-link3',
                    placeholder: 'https://chat.whatsapp.com/...',
                    style: 'direction: ltr;',
                    pattern: 'https://chat\\.whatsapp\\.com/.+'
                }),
                $('<input>', {
                    type: 'text',
                    value: data.telegramGroupLink || '',
                    class: 'form-control mt-2 telegram-group-link',
                    placeholder: 'https://t.me/...',
                    style: 'direction: ltr;',
                    pattern: 'https://t\\.me/.+'
                }),
                $('<input>', {
                    type: 'text',
                    value: data.discordServerLink || '',
                    class: 'form-control mt-2 discord-server-link',
                    placeholder: 'https://discord.gg/...',
                    style: 'direction: ltr;',
                    pattern: 'https://(discord\\.gg|discord\\.com/invite)/.+'
                }),
                '<div class="invalid-feedback">' +
                    '<div>קישורים לקבוצות וואטסאפ חייבים להיות מהצורה: <span style="direction: ltr; unicode-bidi: embed;">https://chat.whatsapp.com/...</span></div>' +
                    '<div>קישורים לקבוצות טלגרם חייבים להיות מהצורה: <span style="direction: ltr; unicode-bidi: embed;">https://t.me/...</span></div>' +
                    '<div>קישורים לשרתי דיסקורד חייבים להיות מהצורה: <span style="direction: ltr; unicode-bidi: embed;">https://discord.gg/...</span> או <span style="direction: ltr; unicode-bidi: embed;">https://discord.com/invite/...</span></div>' +
                '</div>'
            ]
        });

        return result;
    }

    function showWhatsappGroupLink(course) {
        var groupLinksData = {};

        var whatsappGroupDialog = BootstrapDialog.show({
            title: 'קבוצת וואטסאפ/טלגרם/דיסקורד',
            message: '<div class="whatsapp-group-link-content">טוען נתונים...</div>',
            onshow: function (dialog) {
                dialog.getButton('update-link').disable();
            },
            buttons: [{
                id: 'update-link',
                label: 'עדכן קישורים',
                action: function (dialog) {
                    var content = dialog.getModalBody().find('.whatsapp-group-link-content');

                    var form = content.find('form').get(0);
                    if (!form) {
                        content.html(makeWhatsappGroupLinkForm(groupLinksData));
                        content.find('form input:first').focus();
                        return;
                    }

                    if (form.checkValidity() === false) {
                        form.classList.add('was-validated');
                        return;
                    }
                    form.classList.remove('was-validated');

                    var button = dialog.getButton('update-link');
                    button.disable();

                    var newGroupLinksData = {};
                    var newGroupLinksDataWithDelete = {};
                    var newGroupLinksDataSelectors = {
                        whatsappGroupLink: '.whatsapp-group-link',
                        whatsappGroupLink2: '.whatsapp-group-link2',
                        whatsappGroupLink3: '.whatsapp-group-link3',
                        telegramGroupLink: '.telegram-group-link',
                        discordServerLink: '.discord-server-link'
                    };

                    Object.keys(newGroupLinksDataSelectors).forEach(function (key) {
                        var selector = newGroupLinksDataSelectors[key];
                        var url = content.find(selector).val()
                            .trim()
                            .replace(/[?&]fbclid=[a-zA-Z0-9_-]+$/, '')
                            .replace(/[?&]mode=\w+$/, '');

                        if (url !== '') {
                            newGroupLinksData[key] = url;
                            newGroupLinksDataWithDelete[key] = url;
                        } else {
                            newGroupLinksDataWithDelete[key] = firebase.firestore.FieldValue.delete();
                        }
                    });

                    firebase.firestore().collection('courseExtraDetails').doc(course)
                        .set(newGroupLinksDataWithDelete, { merge: true })
                        .then(function () {
                            groupLinksData = newGroupLinksData;
                            content.html(makeWhatsappGroupLinkContent(groupLinksData));
                            button.enable();
                        }, function (error) {
                            button.enable();
                            alert('Error writing document: ' + error);
                        });
                }
            }, {
                label: 'סגור',
                action: function (dialog) {
                    dialog.close();
                }
            }]
        });

        var onError = function (errorMessage) {
            whatsappGroupDialog.getModalBody().find('.whatsapp-group-link-content')
                .text(errorMessage);
        };

        var authenticated = firebase.auth &&
            firebase.auth().currentUser !== null;
        if (!authenticated) {
            onError('יש להתחבר לחשבון שלכם במערכת כדי לצפות בקישורים לקבוצות הקורס.');
        } else if (typeof firebase !== 'undefined') {
            firebase.firestore().collection('courseExtraDetails').doc(course).get()
                .then(function (doc) {
                    if (doc.exists) {
                        groupLinksData = doc.data();
                    }

                    whatsappGroupDialog.getModalBody().find('.whatsapp-group-link-content')
                        .html(makeWhatsappGroupLinkContent(groupLinksData));

                    whatsappGroupDialog.getButton('update-link').enable();
                }, function (error) {
                    onError('טעינת הנתונים נכשלה. נסו שוב מאוחר יותר.');
                });
        } else {
            onError('שירות Firebase אינו זמין כרגע.');
        }
    }

    CourseButtonList.prototype.addCourse = function (course) {
        var that = this;

        var courseTitle = that.courseManager.getTitle(course);

        // A wrapper div for proper word wrapping of the content text.
        var spanAbsolute = $('<div class="content-wrapper"></div>').html($('<span class="content-absolute"></span>').text(courseTitle));
        var spanBoldHidden = $('<span class="content-bold-hidden"></span>').text(courseTitle);

        // Create drag handle (only visible when not readonly)
        var dragHandle = $('<span class="course-button-list-drag-handle">' +
            '<i class="fas fa-grip-vertical"></i>' +
            '</span>');

        var button = $('<li' +
            ' class="list-group-item active course-button-list-item"' +
            ' data-course-number="' + course + '">' +
            '</li>');
        var badge = $('<span class="badge badge-secondary float-right">' +
            '<span class="course-button-list-badge-text">i</span>' +
            '</span>');
        var initialStudentCount = that.courseStudentCounts[course] || 0;
        var studentCountBadge = $('<span class="badge badge-dark float-right course-student-count-badge">' +
            '<i class="fas fa-user-friends course-student-count-icon"></i> ' +
            '<span class="course-student-count-value">' + initialStudentCount + '</span>' +
            '</span>');
        studentCountBadge.prop('title', getStudentCountTooltipText(initialStudentCount))
            .attr('data-toggle', 'tooltip')
            .tooltip({
                placement: 'top',
                trigger: 'hover'
            })
            .click(function (e) {
                e.stopPropagation();
            });

        var initialFriendData = that.courseFriendCounts[course] || { count: 0, names: [] };
        var initialFriendCount = typeof initialFriendData === 'object' ? (initialFriendData.count || 0) : (initialFriendData || 0);
        var initialFriendNames = typeof initialFriendData === 'object' ? (initialFriendData.names || []) : [];
        var friendCountBadge = $('<span class="badge badge-danger float-right course-friend-count-badge">' +
            '<i class="fas fa-heart course-friend-count-icon"></i> ' +
            '<span class="course-friend-count-value">' + initialFriendCount + '</span>' +
            '</span>');
        friendCountBadge.prop('title', getFriendCountTooltipText(initialFriendCount, initialFriendNames))
            .attr('data-toggle', 'tooltip')
            .tooltip({
                placement: 'top',
                trigger: 'hover'
            })
            .click(function (e) {
                e.stopPropagation();
                e.preventDefault();
                friendCountBadge.tooltip('hide');
                that.showCourseFriendsModal(course);
            });

        var color = that.colorGenerator(course);
        button.css('background-color', color)
            .click(function () {
                if (!that.readonly) {
                    onCourseButtonClick($(this), course);
                }
            })
            .hover(function () {
                $(this).addClass('course-button-list-item-hovered');
                that.onHoverIn(course);
            },
            function () {
                $(this).removeClass('course-button-list-item-hovered');
                that.onHoverOut(course);
            })
            .append(dragHandle, spanAbsolute, spanBoldHidden, badge, studentCountBadge, friendCountBadge);

        // Add tooltip to badge.
        var courseDescriptionHtml = that.courseManager.getDescription(course, {html: true});
        badge.hover(
            function () {
                $(this).removeClass('badge-secondary');
                $(this).addClass('badge-primary');
            }, function () {
                $(this).removeClass('badge-primary');
                $(this).addClass('badge-secondary');
            }
        ).click(function (e) {
            e.stopPropagation(); // don't execute parent button onclick

            gtag('event', 'course-button-list-info-click');

            var firstTimeTooltipBadge = that.badgeContainer.find('[data-special-tooltip="first-time"]');
            if (firstTimeTooltipBadge.length > 0) {
                firstTimeTooltipBadge.tooltip('dispose');
                addTooltipToBadge(firstTimeTooltipBadge, courseDescriptionHtml, false);
                try {
                    localStorage.setItem('dontShowHistogramsTip', Date.now().toString());
                } catch (e) {
                    // localStorage is not available in IE/Edge when running from a local file.
                }
            }

            $(this).tooltip('hide');
            showBootstrapDialogWithModelessButton('course-info', {
                title: courseTitle,
                size: BootstrapDialog.SIZE_WIDE,
                message: '<div class="course-information"></div><br><br>' +
                    '<div class="course-feedback"></div>' +
                    '<h3 class="text-center">היסטוגרמות</h3><div class="inline-histograms"></div>',
                onshow: function (dialog) {
                    that.infoDialogs.push(dialog);

                    setInfoDialogContent(dialog, course, that.courseManager);
                },
                onhidden: function (dialog) {
                    var index = that.infoDialogs.indexOf(dialog);
                    if (index !== -1) {
                        that.infoDialogs.splice(index, 1);
                    }
                }
            });
        });

        var showFirstTimeTooltip = false;
        if (that.badgeContainer.find('li.list-group-item:first').length === 0) {
            try {
                showFirstTimeTooltip = !localStorage.getItem('dontShowHistogramsTip');
            } catch (e) {
                // localStorage is not available in IE/Edge when running from a local file.
            }
        }

        var tooltipHtml = courseDescriptionHtml;
        if (showFirstTimeTooltip) {
            tooltipHtml = 'לחצו כאן להצגת היסטוגרמות וחוות דעת על הקורס';
        }

        addTooltipToBadge(badge, tooltipHtml, showFirstTimeTooltip);

        that.badgeContainer.append(button);

        // Initialize sortable after first course is added
        that.initializeSortableIfNeeded();

        if (showFirstTimeTooltip) {
            // Without setTimeout, if the list is hidden, the tooltip won't
            // scroll with the list once the list is shown.
            setTimeout(function () {
                badge.tooltip('show');
            }, 0);
        }

        function addTooltipToBadge(badge, tooltipHtml, firstTimeTooltip) {
            var trigger = 'hover';
            var extraClass = '';
            var extraClassInner = '';
            if (firstTimeTooltip) {
                trigger = 'manual';
                extraClass = ' course-button-list-tooltip-persistent';
                badge.attr('data-special-tooltip', 'first-time');
            } else {
                extraClassInner = ' course-description-tooltip-inner';
                badge.removeAttr('data-special-tooltip');
            }

            badge.prop('title', tooltipHtml)
                .attr('data-toggle', 'tooltip')
                .tooltip({
                    html: true,
                    placement: 'right',
                    template: '<div class="tooltip' + extraClass + '" role="tooltip"><div class="arrow arrow-fix-placement"></div><div class="tooltip-inner' + extraClassInner + '"></div></div>',
                    trigger: trigger
                });
        }

        function onCourseButtonClick(button, course) {
            if (button.hasClass('active')) {
                button.removeClass('active').removeClass('course-button-list-item-conflicted');
                button.find('.content-absolute').removeClass('course-button-list-content-has-hidden')
                    .tooltip('dispose');
                button.css('background-color', '');
                that.onDisableCourse(course);
            } else {
                button.addClass('active');
                var color = that.colorGenerator(course);
                button.css('background-color', color);
                that.onEnableCourse(course);
            }
        }
    };

    CourseButtonList.prototype.initializeSortableIfNeeded = function () {
        var that = this;

        // Don't initialize if already done, or if readonly
        if (that.sortableInitialized || that.readonly) {
            return;
        }

        // Don't initialize if no courses yet
        if (that.badgeContainer.find('li.list-group-item').length === 0) {
            return;
        }

        that.sortableInitialized = true;

        // Track if item should be deleted and original position
        var shouldDelete = false;
        var cachedHeight = 0;
        var originalIndex = -1;

        // Initialize jQuery UI sortable
        that.badgeContainer.sortable({
            handle: '.course-button-list-drag-handle',
            placeholder: 'course-button-list-item ui-sortable-placeholder',
            tolerance: 'pointer',
            cursor: 'move',
            opacity: 0.8,
            delay: 100, // Helps distinguish between click and drag
            distance: 5, // Minimum distance to start drag
            connectWith: '.course-button-list-delete-area',

            // Helper event - fires before start, get height while item is still visible
            helper: function(event, item) {
                // Cache the height before the item gets hidden
                cachedHeight = item.outerHeight();
                return item.clone();
            },

            // Start event - clean up UI and show delete area
            start: function(event, ui) {
                shouldDelete = false;

                // Store the original index to detect if position changed
                originalIndex = ui.item.index();

                // Hide any visible tooltips
                that.badgeContainer.find('[data-toggle="tooltip"]').tooltip('hide');

                // Add helper class for additional styling
                ui.helper.addClass('ui-sortable-helper');

                // Set placeholder height using cached value (item is still visible when cached)
                ui.placeholder.outerHeight(cachedHeight);

                // Show delete area (if it exists)
                if (that.deleteArea) {
                    that.deleteArea.fadeIn(150);
                }
            },

            // Stop event - save new order or delete course
            stop: function(event, ui) {
                // Hide delete area (if it exists)
                if (that.deleteArea) {
                    that.deleteArea.fadeOut(150);
                }

                if (shouldDelete) {
                    // Get course number before removing the element
                    var course = ui.item.attr('data-course-number');

                    // Remove the item from DOM
                    ui.item.remove();

                    // Call onDisableCourse to handle the deletion
                    if (course && that.onDisableCourse) {
                        that.onDisableCourse(course);
                    }
                } else {
                    // Only call onReorder if position actually changed
                    var newIndex = ui.item.index();
                    if (newIndex !== originalIndex && that.onReorder) {
                        that.onReorder();
                    }
                }

                shouldDelete = false;
            }
        });

        // Make delete area droppable (only if it exists)
        if (that.deleteArea) {
            that.deleteArea.droppable({
                accept: '.course-button-list-item',
                tolerance: 'pointer',
                hoverClass: 'ui-droppable-hover',
                over: function(event, ui) {
                    shouldDelete = true;
                },
                out: function(event, ui) {
                    shouldDelete = false;
                }
            });
        }
    };

    CourseButtonList.prototype.destroySortable = function () {
        var that = this;

        if (that.sortableInitialized) {
            try {
                that.badgeContainer.sortable('destroy');
            } catch (e) {
                // Sortable may not be initialized, ignore
            }

            if (that.deleteArea) {
                try {
                    that.deleteArea.droppable('destroy');
                } catch (e) {
                    // Droppable may not be initialized, ignore
                }
            }

            that.sortableInitialized = false;
        }
    };

    function setInfoDialogContent(dialog, course, courseManager) {
        var modalBody = dialog.getModalBody();

        var courseDescriptionHtmlWithLinks = courseManager.getDescription(course, {
            html: true,
            relatedCourseInfo: true,
            links: true,
            whatsappGroupLink: true,
            logging: true
        });

        var courseInfo = $('<div>', {
            html: courseDescriptionHtmlWithLinks
        });

        courseInfo.find('.whatsapp-group-link').click(function () {
            showWhatsappGroupLink(courseManager.toNewCourseNumber(course));
            return false;
        });

        // Put links on course numbers.
        // Replace only text inside element: https://stackoverflow.com/a/11867485
        courseInfo.contents().filter(function () {
            return this.nodeType === Node.TEXT_NODE;
        }).each(function () {
            var replaced = false;
            var html = $('<div>').text(this.textContent).html().replace(/\b(?:\d{5,8})\b/g, function (match) {
                var matchCourse = courseManager.toSemesterFormatCourseNumber(
                    courseManager.stringToCourseNumber(match));
                if (matchCourse === course) {
                    return match;
                }

                var url;
                if (currentSemester < '202401') {
                    if (matchCourse.length !== 6) {
                        return match;
                    }

                    url = 'https://students.technion.ac.il/local/technionsearch/course/' + matchCourse;
                } else {
                    if (matchCourse.length !== 8) {
                        return match;
                    }

                    var currentSemesterYear = currentSemester.slice(0, 4);
                    var currentSemesterSapSemester = parseInt(currentSemester.slice(4), 10) - 1 + 200;
                    url = 'https://portalex.technion.ac.il/ovv/?sap-theme=sap_belize&sap-language=HE&sap-ui-language=HE#/details/' + currentSemesterYear + '/' + currentSemesterSapSemester + '/SM/' + matchCourse;
                }

                var tooltipTitle;
                var onmouseover = undefined;
                if (courseManager.doesExist(matchCourse)) {
                    tooltipTitle = courseManager.getTitle(matchCourse);
                } else {
                    tooltipTitle = '(לא מועבר בסמסטר)';

                    var courseNameUrl = 'https://michael-maltsev.github.io/technion-course-names/num/' + matchCourse;
                    onmouseover = 'var that = this;' +
                        'if (!$(that).attr("data-name-loading")) {' +
                            '$(that).attr("data-name-loading", true);' +
                            '$.get("' + courseNameUrl + '", function (name) {' +
                                '$(that).attr("data-original-title", "' + matchCourse + ' - " + name + " (לא מועבר בסמסטר)");' +
                                'if ($(that).is(":hover")) { $(that).tooltip("show"); }' +
                            '});' +
                        '}';
                }

                replaced = true;
                return $('<a>', {
                    href: url,
                    target: '_blank',
                    rel: 'noopener',
                    onclick: 'gtag(\'event\', \'info-click-dependency-link-rishum\')',
                    onmouseover: onmouseover,
                    title: tooltipTitle,
                    'data-toggle': 'tooltip',
                    'data-trigger': 'hover',
                    text: match
                })[0].outerHTML;
            });

            if (replaced) {
                var newElement = $('<span>', { html: html });
                newElement.find('[data-toggle="tooltip"]').tooltip();
                $(this).replaceWith(newElement);
            }
        });

        modalBody.find('.course-information').html(courseInfo);

        var courseFeedback = new CourseFeedback(modalBody.find('.course-feedback'), {});
        courseFeedback.loadFeedback(courseManager.toNewCourseNumber(course));

        var histogramBrowser = new HistogramBrowser(modalBody.find('.inline-histograms'), {});
        histogramBrowser.loadHistograms(courseManager.toNewCourseNumber(course));
    }

    CourseButtonList.prototype.setFloatingCourseInfo = function (course) {
        var that = this;

        if (that.infoDialogs.length === 0) {
            return;
        }

        var dialog = that.infoDialogs[that.infoDialogs.length - 1];

        var courseTitle = that.courseManager.getTitle(course);
        if (dialog.getTitle() === courseTitle) {
            return; // already showing this course
        }

        dialog.setTitle(courseTitle);

        setInfoDialogContent(dialog, course, that.courseManager);
    };

    CourseButtonList.prototype.setHovered = function (course) {
        var selector = 'li.list-group-item[data-course-number="' + course + '"]';
        this.badgeContainer.find(selector).addClass('course-button-list-item-hovered');
    };

    CourseButtonList.prototype.removeHovered = function (course) {
        var selector = 'li.list-group-item[data-course-number="' + course + '"]';
        this.badgeContainer.find(selector).removeClass('course-button-list-item-hovered');
    };

    CourseButtonList.prototype.setConflicted = function (course) {
        var selector = 'li.list-group-item[data-course-number="' + course + '"]';
        this.badgeContainer.find(selector).addClass('course-button-list-item-conflicted');
    };

    CourseButtonList.prototype.removeConflicted = function (course) {
        var selector = 'li.list-group-item[data-course-number="' + course + '"]';
        this.badgeContainer.find(selector).removeClass('course-button-list-item-conflicted');
    };

    CourseButtonList.prototype.setLessonTypesHidden = function (course, lessonTypesHidden) {
        var selector = 'li.list-group-item[data-course-number="' + course + '"] .content-absolute';
        var listGroupTextItem = this.badgeContainer.find(selector);

        if (lessonTypesHidden.length > 0) {
            var title = 'אירועים מהסוגים הבאים הוסתרו מהמערכת:\n' + lessonTypesHidden.sort().join(', ');
            var titleHtml = $('<div>').text(title).html().replace(/\n/g, '<br>');

            listGroupTextItem.addClass('course-button-list-content-has-hidden')
                .tooltip('dispose')
                .prop('title', titleHtml)
                .attr('data-toggle', 'tooltip')
                .tooltip({
                    html: true,
                    placement: 'bottom'
                });
        } else {
            listGroupTextItem.removeClass('course-button-list-content-has-hidden')
                .tooltip('dispose');
        }
    };

    CourseButtonList.prototype.isCourseInList = function (course) {
        var selector = 'li.list-group-item[data-course-number="' + course + '"]';
        return this.badgeContainer.find(selector).length > 0;
    };

    CourseButtonList.prototype.getCourseNumbers = function (onlySelected) {
        var that = this;

        var selector = 'li.list-group-item';
        if (onlySelected) {
            selector += '.active';
        }

        var courseNumbers = [];
        that.badgeContainer.find(selector).each(function () {
            var course = $(this).attr('data-course-number');
            courseNumbers.push(course);
        });

        return courseNumbers;
    };

    CourseButtonList.prototype.setCourseStudentCounts = function (countsMap) {
        var that = this;
        that.courseStudentCounts = countsMap || {};

        that.badgeContainer.find('li.list-group-item').each(function () {
            var item = $(this);
            var course = item.attr('data-course-number');
            var count = that.courseStudentCounts[course] || 0;
            var countBadge = item.find('.course-student-count-badge');
            countBadge.find('.course-student-count-value').text(count);
            var tooltipText = getStudentCountTooltipText(count);
            countBadge.attr('data-original-title', tooltipText)
                .prop('title', tooltipText);
        });
    };

    CourseButtonList.prototype.setCourseFriendCounts = function (countsMap) {
        var that = this;
        that.courseFriendCounts = countsMap || {};

        that.badgeContainer.find('li.list-group-item').each(function () {
            var item = $(this);
            var course = item.attr('data-course-number');
            var friendData = that.courseFriendCounts[course] || { count: 0, names: [] };
            var count = typeof friendData === 'object' ? (friendData.count || 0) : (friendData || 0);
            var names = typeof friendData === 'object' ? (friendData.names || []) : [];
            var countBadge = item.find('.course-friend-count-badge');
            countBadge.find('.course-friend-count-value').text(count);
            var tooltipText = getFriendCountTooltipText(count, names);
            countBadge.attr('data-original-title', tooltipText)
                .prop('title', tooltipText);
        });
    };

    CourseButtonList.prototype.showCourseFriendsModal = function (course) {
        var that = this;
        var friendData = that.courseFriendCounts[course] || { count: 0, names: [], friends: [] };
        var courseTitle = that.courseManager.getTitle(course);

        var modalContent = $('<div class="course-friends-modal-container"></div>');

        var detailsBox = $('<div class="course-friends-details-box p-3 mb-3 rounded border"></div>');
        detailsBox.append($('<div class="course-friends-title font-weight-bold"></div>').text(courseTitle));
        modalContent.append(detailsBox);

        var friends = friendData.friends || [];
        if (friends.length === 0) {
            modalContent.append($('<div class="course-friends-empty text-center py-3">אין חברים הלוקחים קורס זה.</div>'));
        } else {
            var friendsList = $('<div class="list-group"></div>');
            friends.forEach(function (f) {
                var item = $('<div class="list-group-item course-friends-item d-flex justify-content-between align-items-center py-2 px-3"></div>');

                var friendName = f.username || f.displayName || 'חבר';
                var leftSide = $('<div class="d-flex align-items-center" style="cursor: pointer;" title="לחץ לצפייה במערכת של ' + friendName + '"></div>');
                leftSide.append($('<span class="ml-3 text-danger"><i class="fas fa-heart fa-lg"></i></span>'));

                var nameBox = $('<div></div>');
                var nameDiv = $('<div class="course-friends-name font-weight-bold"></div>').text(friendName);
                if (typeof RoleManager !== 'undefined') {
                    RoleManager.applyRoleHover(nameDiv, f);
                } else if (f.isAdmin || f.level === 1) {
                    nameDiv.addClass('admin-golden-gradient');
                } else if (f.level === 2) {
                    nameDiv.addClass('role-atmosphere-gradient');
                }
                nameBox.append(nameDiv);
                if (f.email) {
                    nameBox.append($('<div class="course-friends-email small"></div>').text(f.email));
                }
                leftSide.append(nameBox);

                var doView = function () {
                    $('.modal').modal('hide');
                    var viewFn = window.cheeseForkViewFriendSchedule;
                    if (viewFn && f.uid) {
                        viewFn(f.uid, friendName);
                    }
                };
                leftSide.click(doView);

                var viewBtn = $('<button type="button" class="btn btn-sm btn-outline-primary">' +
                    '<i class="fas fa-calendar-alt ml-1"></i> צפה במערכת' +
                    '</button>').click(doView);

                item.append(leftSide, viewBtn);
                friendsList.append(item);
            });
            modalContent.append(friendsList);
        }

        BootstrapDialog.show({
            title: $('<span class="d-flex align-items-center"><i class="fas fa-heart text-danger ml-2"></i> חברים הלוקחים את הקורס (' + friends.length + ')</span>'),
            message: modalContent,
            buttons: [{
                label: 'סגור',
                cssClass: 'btn-secondary',
                action: function (dialog) {
                    dialog.close();
                }
            }]
        });
    };

    CourseButtonList.prototype.clear = function () {
        this.badgeContainer.find('[data-toggle="tooltip"]').tooltip('hide');
        this.destroySortable();
        this.badgeContainer.empty();
    };

    CourseButtonList.prototype.setAvailableSlotsActive = function (active) {
        var that = this;
        that.availableSlotsActive = !!active;
        if (!that.availableSlotsButton) {
            return;
        }
        if (that.availableSlotsActive) {
            var color = that.colorGenerator('הצג חלונות פנויים');
            that.availableSlotsButton.addClass('active').css('background-color', color);
        } else {
            that.availableSlotsButton.removeClass('active').css('background-color', '');
        }
    };

    CourseButtonList.prototype.setAvailableSlotsHovered = function () {
        if (this.availableSlotsButton) {
            this.availableSlotsButton.addClass('course-button-list-item-hovered');
        }
    };

    CourseButtonList.prototype.removeAvailableSlotsHovered = function () {
        if (this.availableSlotsButton) {
            this.availableSlotsButton.removeClass('course-button-list-item-hovered');
        }
    };

    CourseButtonList.prototype.setReadonly = function (readonly) {
        var that = this;
        that.readonly = !!readonly;
        if (that.readonly) {
            that.element.addClass('course-button-list-readonly');
            that.destroySortable();
        } else {
            that.element.removeClass('course-button-list-readonly');
            that.initializeSortableIfNeeded();
        }
    };

    return CourseButtonList;
})();
